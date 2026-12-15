const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { WxLoginService, guidRegistrar, newClientGuid, registerClientGuid } = require('../dist/services/wx-login/service');
const { encodeClientFrame, parseWsUrl } = require('../dist/services/wx-login/ws');

test('WeChat confirm fetches user info and uses nick_name for the session nickname', async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    const responses = [
        '{}',
        JSON.stringify({ code: 0, ext_info: { list_s: { login_buffer: { value: ['login-buffer'] } } } }),
        JSON.stringify({ code: 0, nick_name: 'wechat-nickname', head_img_url: 'https://example.test/avatar.jpg' }),
    ];

    globalThis.fetch = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        const body = responses.shift();
        assert.notEqual(body, undefined);
        return {
            status: 200,
            headers: new Headers(),
            arrayBuffer: async () => Buffer.from(body),
        };
    };

    try {
        const session = {
            cookies: new Map([
                ['openid', 'openid-value'],
                ['accesstoken', 'access-token-value'],
                ['refreshtoken', 'refresh-token-value'],
            ]),
            uuid: 'uuid',
            oauthCode: 'oauth-code',
        };

        await new WxLoginService().confirm(session);

        assert.deepEqual(calls.map(call => new URL(call.url).pathname), [
            '/pc_yyb/pcyyb_oauth',
            '/pc_yyb_auth/pcyyb_get_wx_login_buffer_auth',
            '/pc_yyb/pcyyb_get_user_info',
        ]);
        assert.equal(session.nickname, 'wechat-nickname');
        const infoHeaders = calls[2].init.headers;
        const timestamp = infoHeaders.get('Ual-Access-Timestamp');
        const nonce = infoHeaders.get('Ual-Access-Nonce');
        assert.equal(infoHeaders.get('Ual-Access-Access-Token'), 'access-token-value');
        assert.equal(infoHeaders.get('Ual-Access-Openid'), 'openid-value');
        assert.equal(
            infoHeaders.get('Ual-Access-Signature'),
            crypto.createHash('md5').update(`${timestamp}${nonce}`).digest('hex'),
        );
    }
    finally {
        globalThis.fetch = originalFetch;
    }
});

test('WeChat QR session registers a client guid and uses it as the OAuth state', async () => {
    const originalFetch = globalThis.fetch;
    const originalRegistrar = guidRegistrar.current;
    const calls = [];
    const registered = [];
    guidRegistrar.current = async (guid) => {
        registered.push(guid);
    };
    globalThis.fetch = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        const target = String(url);
        if (target.includes('/connect/qrconnect'))
            return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from('<img src="/connect/qrcode/qr-uuid-1">') };
        return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from([0x89, 0x50, 0x4E, 0x47]) };
    };

    try {
        const { session } = await new WxLoginService().createQrSession();
        assert.equal(registered.length, 1);
        assert.match(registered[0], /^[0-9a-f]{32}$/);
        assert.equal(session.guid, registered[0]);
        assert.equal(session.uuid, 'qr-uuid-1');
        const qrconnect = new URL(calls[0].url);
        assert.equal(qrconnect.searchParams.get('state'), registered[0]);
    }
    finally {
        globalThis.fetch = originalFetch;
        guidRegistrar.current = originalRegistrar;
    }
});

test('WeChat confirm sends guid cookie, client UA, referer and Ual-Access-Guid', async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    const responses = [
        '{}',
        JSON.stringify({ code: 0, ext_info: { list_s: { login_buffer: { value: ['login-buffer'] } } } }),
        JSON.stringify({ code: 0, nick_name: 'guid-nickname' }),
    ];
    globalThis.fetch = async (url, init = {}) => {
        calls.push({ url: String(url), init });
        return {
            status: 200,
            headers: new Headers(),
            arrayBuffer: async () => Buffer.from(responses.shift() || '{}'),
        };
    };

    try {
        const session = {
            cookies: new Map([['openid', 'openid-value'], ['accesstoken', 'access-token-value']]),
            uuid: 'uuid',
            oauthCode: 'oauth-code',
            guid: '0123456789abcdef0123456789abcdef',
        };
        await new WxLoginService().confirm(session);

        const callback = new URL(calls[0].url);
        assert.equal(callback.searchParams.get('state'), session.guid);
        const headers = calls[0].init.headers;
        assert.equal(headers.get('Ual-Access-Guid'), session.guid);
        assert.equal(headers.get('User-Agent'), 'YYBAppClient/5.10.8200.6949');
        assert.equal(headers.get('Referer'), 'https://open.weixin.qq.com/');
        assert.ok(String(headers.get('Cookie')).includes('guid=0123456789abcdef0123456789abcdef'));
        assert.equal(session.nickname, 'guid-nickname');
    }
    finally {
        globalThis.fetch = originalFetch;
    }
});

test('WeChat callback cookie values keep working when the server quotes them', async () => {
    const originalFetch = globalThis.fetch;
    const headers = new Headers();
    headers.append('set-cookie', 'openid="quoted-openid"; Path=/; Domain=.qq.com');
    headers.append('set-cookie', 'accesstoken="quoted-token"; Path=/; Domain=.qq.com');
    const responses = [
        { status: 200, headers },
        { status: 200, headers: new Headers(), body: JSON.stringify({ code: 0, ext_info: { list_s: { login_buffer: { value: ['login-buffer'] } } } }) },
        { status: 200, headers: new Headers(), body: JSON.stringify({ code: 0, nick_name: 'quoted' }) },
    ];
    globalThis.fetch = async () => {
        const next = responses.shift();
        return {
            status: next.status,
            headers: next.headers,
            arrayBuffer: async () => Buffer.from(next.body || '{}'),
        };
    };

    try {
        const session = {
            cookies: new Map(),
            uuid: 'uuid',
            oauthCode: 'oauth-code',
            guid: '0123456789abcdef0123456789abcdef',
        };
        await new WxLoginService().confirm(session);
        assert.equal(session.openid, 'quoted-openid');
        assert.equal(session.nickname, 'quoted');
    }
    finally {
        globalThis.fetch = originalFetch;
    }
});

test('client guid helpers produce a 32-char hex id and encode a masked ping frame', () => {
    assert.match(newClientGuid(), /^[0-9a-f]{32}$/);
    assert.equal(typeof registerClientGuid, 'function');
    assert.equal(parseWsUrl('wss://yybadaccessuse.3g.qq.com/pcyyb/subscribe').tls, true);
    assert.equal(parseWsUrl('wss://yybadaccessuse.3g.qq.com/pcyyb/subscribe').path, '/pcyyb/subscribe');
    const frame = encodeClientFrame(0x9, Buffer.from('{"guid":"x","type":2}'));
    assert.equal(frame[0], 0x89);
    assert.ok(frame.length > 2);
});

test('WeChat session keeps guid subscription open until confirm or destroy', async () => {
    const originalFetch = globalThis.fetch;
    const originalRegistrar = guidRegistrar.current;
    let closed = 0;
    guidRegistrar.current = async () => ({ close: () => { closed += 1; } });
    globalThis.fetch = async (url) => {
        const target = String(url);
        if (target.includes('/connect/qrconnect'))
            return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from('<img src="/connect/qrcode/qr-uuid-keep">') };
        if (target.includes('/connect/qrcode/'))
            return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from([0x89, 0x50, 0x4E, 0x47]) };
        if (target.includes('/pc_yyb/pcyyb_oauth')) {
            assert.equal(closed, 0, 'OAuth 回调发出时订阅应仍保持打开');
            const h = new Headers();
            h.append('set-cookie', 'openid=oid; Path=/');
            h.append('set-cookie', 'accesstoken=atk; Path=/');
            return { status: 200, headers: h, arrayBuffer: async () => Buffer.from('{}') };
        }
        if (target.includes('pcyyb_get_wx_login_buffer_auth'))
            return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from(JSON.stringify({ code: 0, ext_info: { list_s: { login_buffer: { value: ['buf'] } } } })) };
        return { status: 200, headers: new Headers(), arrayBuffer: async () => Buffer.from(JSON.stringify({ code: 0, nick_name: 'ok' })) };
    };

    try {
        const svc = new WxLoginService();
        const { session } = await svc.createQrSession();
        assert.equal(closed, 0);
        session.oauthCode = 'code-1';
        await svc.confirm(session);
        assert.equal(closed, 1);
        svc.destroy(session);
        assert.equal(closed, 1);
    } finally {
        globalThis.fetch = originalFetch;
        guidRegistrar.current = originalRegistrar;
    }
});
