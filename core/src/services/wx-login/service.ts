import crypto from 'node:crypto';
import { getNativeWxLoginCode } from './native-protocol';
import { wsSubscribe } from './ws';

const QR_CONNECT_URL = 'https://open.weixin.qq.com/connect/qrconnect';
const QR_IMAGE_BASE = 'https://open.weixin.qq.com/connect/qrcode/';
const QR_POLL_URL = 'https://long.open.weixin.qq.com/connect/l/qrconnect';
const CALLBACK_URL = 'https://yybadaccess.3g.qq.com/pc_yyb/pcyyb_oauth';
const LOGIN_BUFFER_URL = 'https://yybadaccess.3g.qq.com/pc_yyb_auth/pcyyb_get_wx_login_buffer_auth';
const USER_INFO_URL = 'https://yybadaccess.3g.qq.com/pc_yyb/pcyyb_get_user_info';
const OAUTH_APP_ID = 'wxd44977328b36e647';
/** 桌面客户端 WebSocket 激活端点：扫码前必须先注册 guid，否则 OAuth 回调 403 / -107。
 *  wss 主机是 yybadaccessuse（多一个 use），与 HTTP 的 yybadaccess 不是同一个主机。 */
const SUBSCRIBE_URL = 'wss://yybadaccessuse.3g.qq.com/pcyyb/subscribe';
/** 官方桌面客户端身份与回调页来源，OAuth 网关同时校验这两项。 */
const CLIENT_USER_AGENT = 'YYBAppClient/5.10.8200.6949';
const WEIXIN_REFERER = 'https://open.weixin.qq.com/';
const GUID_REGISTER_TIMEOUT_MS = 12_000;
const USER_AGENT = 'Mozilla/5.0';
const LOGIN_BUFFER_ACCESS_KEY = 'wgrdg373hy26ww2';

export type ScanStatus = 'waiting' | 'scanned' | 'authorized' | 'cancelled' | 'expired';

export interface WxLoginSession {
    cookies: Map<string, string>;
    uuid: string;
    /** 扫码会话 guid：既是 OAuth state，也是回调时网关校验的 Ual-Access-Guid。 */
    guid?: string;
    /** 维持 guid 在线的 WebSocket 订阅关闭句柄（回调完成或会话销毁时关闭）。 */
    closeSubscription?: () => void;
    oauthCode?: string;
    openid?: string;
    nickname?: string;
    loginBuffer?: string;
}

interface HttpResult {
    status: number;
    body: Buffer;
    headers: Headers;
}

function cookieHeader(cookies: Map<string, string>): string {
    return Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; ');
}

function storeCookies(cookies: Map<string, string>, headers: Headers): void {
    const headerValue = headers.get('set-cookie');
    const values = typeof (headers as any).getSetCookie === 'function'
        ? (headers as any).getSetCookie()
        : headerValue ? [headerValue] : [];
    for (const value of values) {
        const pair = value.split(';', 1)[0].trim();
        const separator = pair.indexOf('=');
        if (separator <= 0) continue;
        // 回调偶发下发带双引号的 cookie 值（guid="..."），不剥引号会让后续请求头失效。
        const rawValue = pair.slice(separator + 1).trim().replace(/^"([\s\S]*)"$/, '$1');
        cookies.set(pair.slice(0, separator), rawValue);
    }
}

async function request(url: string, cookies: Map<string, string>, init: RequestInit = {}, timeout = 35_000): Promise<HttpResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        let currentUrl = url;
        let method = init.method || 'GET';
        let body = init.body;
        for (let redirects = 0; redirects <= 5; redirects++) {
            const headers = new Headers(init.headers);
            if (!headers.has('User-Agent')) headers.set('User-Agent', USER_AGENT);
            if (cookies.size) headers.set('Cookie', cookieHeader(cookies));
            const response = await fetch(currentUrl, { ...init, method, body, headers, redirect: 'manual', signal: controller.signal });
            storeCookies(cookies, response.headers);
            const location = response.headers.get('location');
            if (response.status < 300 || response.status >= 400 || !location) {
                return { status: response.status, body: Buffer.from(await response.arrayBuffer()), headers: response.headers };
            }
            currentUrl = new URL(location, currentUrl).toString();
            if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
                method = 'GET';
                body = undefined;
            }
        }
        throw new Error('Too many redirects while contacting WeChat');
    } finally {
        clearTimeout(timer);
    }
}

function requiredCookie(cookies: Map<string, string>, name: string): string {
    const value = cookies.get(name);
    if (!value) throw new Error(`WeChat OAuth callback did not provide ${name}`);
    return value;
}

/** 32 位小写十六进制 guid，与桌面客户端形态一致。 */
export function newClientGuid(): string {
    return crypto.randomBytes(16).toString('hex');
}

/**
 * 经 subscribe 网关注册 guid：TLS WebSocket 发 PING（负载 {"guid":"<guid>","type":2}），
 * 收到 PONG 才算激活。未注册的 guid 在 OAuth 回调会被网关直接拒绝（403 / -107）。
 */
export async function registerClientGuid(guid: string, timeoutMs = GUID_REGISTER_TIMEOUT_MS): Promise<{ close: () => void }> {
    try {
        return await wsSubscribe(SUBSCRIBE_URL, JSON.stringify({ guid, type: 2 }), timeoutMs);
    } catch (error: any) {
        const detail = String(error?.message || error);
        if (/timed out|timeout/i.test(detail)) {
            throw new Error('微信客户端 GUID 注册未收到 pong，请检查网络后重试（wss://yybadaccessuse.3g.qq.com 不可达或被拦截）');
        }
        throw new Error(`微信客户端 GUID 注册失败：${detail.slice(0, 120)}`);
    }
}

/** 可注入的 guid 注册入口：运行时走真实 WebSocket，测试里替换成桩。 */
export const guidRegistrar: { current: (guid: string, timeoutMs?: number) => Promise<{ close?: () => void } | void> } = {
    current: (guid, timeoutMs) => registerClientGuid(guid, timeoutMs),
};

/**
 * Keep the OAuth callback parser as a fallback. The authoritative profile is
 * fetched from pcyyb_get_user_info after the login buffer is issued.
 */
function extractNickname(body: Buffer): string | undefined {
    let callbackData: unknown;
    try {
        callbackData = JSON.parse(body.toString('utf8'));
    } catch {
        return undefined;
    }

    if (!callbackData || typeof callbackData !== 'object') return undefined;
    let userInfo = (callbackData as Record<string, unknown>).user_info;
    if (typeof userInfo === 'string') {
        try {
            userInfo = JSON.parse(userInfo);
        } catch {
            return undefined;
        }
    }
    if (!userInfo || typeof userInfo !== 'object') return undefined;

    const info = userInfo as Record<string, unknown>;
    for (const key of ['nickname', 'nick_name', 'nickName']) {
        const value = info[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return undefined;
}

function extractUserInfoNickname(data: unknown): string | undefined {
    if (!data || typeof data !== 'object') return undefined;
    const info = data as Record<string, unknown>;
    for (const key of ['nick_name', 'nickname', 'nickName']) {
        const value = info[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
    }

    // Some responses wrap the profile in user_info; the Go endpoint normally
    // returns nick_name at the top level, but accepting both keeps parsing
    // compatible with deployed response variants.
    let nested = info.user_info;
    if (typeof nested === 'string') {
        try {
            nested = JSON.parse(nested);
        } catch {
            nested = undefined;
        }
    }
    return extractUserInfoNickname(nested);
}

async function fetchUserInfo(
    cookies: Map<string, string>,
    openid: string,
    accessToken: string,
    guid = 'web',
): Promise<unknown> {
    const timestamp = String(Date.now());
    const nonce = String(crypto.randomInt(0, 10000));
    const requestId = String(crypto.randomInt(1000, 10000));
    const signature = crypto.createHash('md5').update(`${timestamp}${nonce}`).digest('hex');
    const response = await request(USER_INFO_URL, cookies, {
        headers: {
            'Ual-Access-Access-Token': accessToken,
            'Ual-Access-Login-Type': '2',
            'Ual-Access-Openid': openid,
            'Ual-Access-Businessid': 'pc_yyb',
            'Ual-Access-Guid': guid,
            'Ual-Access-Nonce': nonce,
            'Ual-Access-Requestid': requestId,
            'Ual-Access-Signature': signature,
            'Ual-Access-Timestamp': timestamp,
        },
    });
    if (response.status < 200 || response.status >= 300) {
        throw new Error(`Unable to obtain WeChat user info (HTTP ${response.status})`);
    }
    return JSON.parse(response.body.toString('utf8'));
}

export class WxLoginService {
    async createQrSession(): Promise<{ session: WxLoginSession; qr: Buffer }> {
        const cookies = new Map<string, string>();
        // 先激活 guid 再出码，并保持订阅连接直到 OAuth 回调完成或会话销毁。
        const guid = newClientGuid();
        const sub = await guidRegistrar.current(guid);
        const closeSubscription = sub && typeof sub.close === 'function' ? sub.close : undefined;
        try {
            const params = new URLSearchParams({
                appid: OAUTH_APP_ID,
                redirect_uri: `${CALLBACK_URL}?login_type=WX`,
                response_type: 'code',
                scope: 'snsapi_login,snsapi_runtime_pcsdk',
                state: guid,
                fast_login: '1',
                self_redirect: 'true',
            });
            const page = await request(`${QR_CONNECT_URL}?${params}`, cookies);
            if (page.status < 200 || page.status >= 300) throw new Error(`Unable to create WeChat QR session (HTTP ${page.status})`);
            const uuid = /\/connect\/qrcode\/([^"'>\s]+)/.exec(page.body.toString('utf8'))?.[1];
            if (!uuid) throw new Error('Unable to parse the WeChat QR session');
            const qr = await request(`${QR_IMAGE_BASE}${encodeURIComponent(uuid)}`, cookies);
            if (qr.status < 200 || qr.status >= 300) throw new Error(`Unable to download WeChat QR image (HTTP ${qr.status})`);
            return { session: { cookies, uuid, guid, closeSubscription }, qr: qr.body };
        } catch (error) {
            try { closeSubscription?.(); } catch {}
            throw error;
        }
    }

    async poll(session: WxLoginSession): Promise<ScanStatus> {
        if (session.oauthCode) return 'authorized';
        const params = new URLSearchParams({ uuid: session.uuid, _: String(Date.now()) });
        const response = await request(`${QR_POLL_URL}?${params}`, session.cookies, {}, 35_000);
        if (response.status < 200 || response.status >= 300) throw new Error(`WeChat QR polling failed (HTTP ${response.status})`);
        const body = response.body.toString('utf8');
        const errcode = /wx_errcode\s*=\s*(\d+)/.exec(body)?.[1];
        if (errcode === '408') return 'waiting';
        if (errcode === '404') return 'scanned';
        if (errcode === '403') return 'cancelled';
        if (errcode === '402') return 'expired';
        if (errcode === '405') {
            const code = /wx_code\s*=\s*'([^']+)'/.exec(body)?.[1];
            if (!code) throw new Error('WeChat authorization response did not include a code');
            session.oauthCode = code;
            return 'authorized';
        }
        throw new Error('Unrecognized WeChat QR polling response');
    }

    async confirm(session: WxLoginSession): Promise<{ openid: string; loginBuffer: string }> {
        if (!session.oauthCode) throw new Error('Waiting for scan authorization');
        // 回调三件套必须一致：URL 的 state、Cookie 的 guid、请求头的 Ual-Access-Guid。
        const guid = session.guid || 'web';
        if (session.guid) session.cookies.set('guid', session.guid);
        const params = new URLSearchParams({ login_type: 'WX', code: session.oauthCode, state: guid });
        let callback: HttpResult;
        try {
            callback = await request(`${CALLBACK_URL}?${params}`, session.cookies, session.guid
                ? { headers: { 'User-Agent': CLIENT_USER_AGENT, 'Referer': WEIXIN_REFERER, 'Ual-Access-Guid': guid } }
                : {});
        } finally {
            try { session.closeSubscription?.(); } catch {}
            session.closeSubscription = undefined;
        }
        if (callback.status === 403) {
            throw new Error(session.guid
                ? 'WeChat authorization callback failed (HTTP 403)：guid 会话未通过网关校验，请重新扫码（会话激活超时或已被风控）'
                : 'WeChat authorization callback failed (HTTP 403)');
        }
        if (callback.status < 200 || callback.status >= 400) throw new Error(`WeChat authorization callback failed (HTTP ${callback.status})`);
        const nickname = extractNickname(callback.body);
        const openid = requiredCookie(session.cookies, 'openid');
        const accessToken = requiredCookie(session.cookies, 'accesstoken');
        const payload = JSON.stringify({ extInfo: { listS: { unionid: { value: [openid] }, user_id: { value: [openid] }, access_token: { value: [accessToken] } }, listI: { user_type: { value: [0] } } } });
        const timestamp = String(Date.now());
        const nonce = String(crypto.randomInt(1000, 10000));
        const signature = crypto.createHash('md5').update(`${payload}${timestamp}${LOGIN_BUFFER_ACCESS_KEY}${nonce}`).digest('hex');
        const response = await request(LOGIN_BUFFER_URL, session.cookies, {
            method: 'POST', body: payload,
            headers: { 'Content-Type': 'application/json', 'Ual-Access-Businessid': 'pc_yyb_auth', 'Ual-Access-Timestamp': timestamp, 'Ual-Access-Nonce': nonce, 'Ual-Access-Signature': signature },
        });
        if (response.status < 200 || response.status >= 300) throw new Error(`Unable to obtain WeChat login buffer (HTTP ${response.status})`);
        const data = JSON.parse(response.body.toString('utf8'));
        const loginBuffer = data?.code === 0 ? data?.ext_info?.list_s?.login_buffer?.value?.[0] : '';
        if (typeof loginBuffer !== 'string' || !loginBuffer) throw new Error('WeChat login buffer response is invalid');
        let userInfoNickname: string | undefined;
        try {
            const userInfo = await fetchUserInfo(session.cookies, openid, accessToken, session.guid || 'web');
            userInfoNickname = extractUserInfoNickname(userInfo);
        } catch {
            // The Go implementation treats profile lookup as best effort.
        }
        session.cookies.clear();
        session.openid = openid;
        session.nickname = userInfoNickname || nickname;
        session.loginBuffer = loginBuffer;
        return { openid, loginBuffer };
    }

    async issueCode(session: WxLoginSession, appId: string): Promise<string> {
        if (!session.loginBuffer) throw new Error('WeChat login session has not been confirmed');
        return getNativeWxLoginCode(session.loginBuffer, appId);
    }

    destroy(session: WxLoginSession): void {
        try { session.closeSubscription?.(); } catch {}
        session.closeSubscription = undefined;
        session.cookies.clear();
        session.guid = undefined;
        session.oauthCode = undefined;
        session.openid = undefined;
        session.nickname = undefined;
        session.loginBuffer = undefined;
    }
}
