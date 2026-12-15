import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

export {};

/**
 * 极简 WebSocket 客户端：只为「发起一帧并等到应答」服务（微信扫码会话激活）。
 * 不做多帧分片、关闭握手与消息队列，读到目标帧或超时立即断开。
 *
 * 为什么需要它：应用宝扫码的 OAuth 回调在网关侧校验 guid 已注册，
 * 未注册的 guid 一律返回 HTTP 403 / -107。官方桌面客户端出码前会先向
 * wss://yybadaccessuse.3g.qq.com/pcyyb/subscribe 发一帧 PING 完成注册。
 */

export interface WsUrl {
    host: string;
    port: number;
    path: string;
    tls: boolean;
}

export function parseWsUrl(rawUrl: string): WsUrl {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error(`invalid WebSocket URL: ${rawUrl}`);
    }
    if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
        throw new Error(`unsupported WebSocket scheme: ${parsed.protocol}`);
    }
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'wss:' ? 443 : 80;
    if (!Number.isSafeInteger(port) || port <= 0) throw new Error(`invalid WebSocket port: ${parsed.port}`);
    return {
        host: parsed.hostname,
        port,
        path: `${parsed.pathname}${parsed.search}` || '/',
        tls: parsed.protocol === 'wss:',
    };
}

/** RFC 6455 客户端帧：必须带掩码。这里只需要小负载的控制帧。 */
export function encodeClientFrame(opcode: number, payload: Buffer): Buffer {
    const mask = crypto.randomBytes(4);
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i += 1) masked[i] ^= mask[i & 3];
    const header: number[] = [0x80 | opcode];
    if (payload.length < 126) {
        header.push(0x80 | payload.length);
    } else if (payload.length <= 0xFFFF) {
        header.push(0x80 | 126, payload.length >> 8, payload.length & 0xFF);
    } else {
        header.push(0x80 | 127);
        const big = Buffer.alloc(8);
        big.writeUInt32BE(payload.length >>> 0, 4);
        header.push(...big);
    }
    return Buffer.concat([Buffer.from(header), Buffer.from(mask), masked]);
}

/** 单次握手 + 发一帧 + 等待指定 opcode 的应答帧；keepAliveMs > 0 时保留连接并返回 close 句柄。 */
function wsExchange(
    rawUrl: string,
    opcode: number,
    payload: Buffer,
    expectOpcode: number,
    timeoutMs: number,
    keepAliveMs = 0,
): Promise<{ opcode: number, payload: Buffer, close: () => void }> {
    const target = parseWsUrl(rawUrl);
    return new Promise((resolve, reject) => {
        let settled = false;
        let socket: net.Socket;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let holdTimer: ReturnType<typeof setTimeout> | undefined;
        const closeSocket = () => {
            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = undefined;
            }
            socket?.destroy();
        };
        const finish = (error: Error | null, reply?: { opcode: number, payload: Buffer }) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (error || keepAliveMs <= 0) {
                closeSocket();
            } else {
                holdTimer = setTimeout(closeSocket, keepAliveMs);
                holdTimer.unref?.();
            }
            if (error) reject(error);
            else resolve({ ...reply!, close: closeSocket });
        };
        timer = setTimeout(() => finish(new Error('WebSocket round trip timed out')), timeoutMs);

        const open = target.tls
            ? tls.connect({ host: target.host, port: target.port, servername: target.host })
            : net.connect({ host: target.host, port: target.port });
        socket = open as unknown as net.Socket;

        open.on('error', (error: Error) => {
            if (settled) closeSocket();
            else finish(error);
        });
        open.on('close', () => {
            if (settled) closeSocket();
            else finish(new Error('WebSocket closed before reply'));
        });
        open.on('connect', () => {
            if (!target.tls) handshake();
        });
        const tlsSocket = open as unknown as tls.TLSSocket;
        tlsSocket.on('secureConnect', () => handshake());

        let handshakeDone = false;
        let buffer = Buffer.alloc(0);
        function handshake() {
            if (handshakeDone) return;
            const key = crypto.randomBytes(16).toString('base64');
            const request = [
                `GET ${target.path} HTTP/1.1`,
                `Host: ${target.host}`,
                'Upgrade: websocket',
                'Connection: Upgrade',
                `Sec-WebSocket-Key: ${key}`,
                'Sec-WebSocket-Version: 13',
                '\r\n',
            ].join('\r\n');
            open.write(request);
        }

        open.on('data', (chunk: Buffer) => {
            if (settled) return;
            buffer = Buffer.concat([buffer, chunk]);
            if (!handshakeDone) {
                const end = buffer.indexOf('\r\n\r\n');
                if (end < 0) return;
                const head = buffer.subarray(0, end).toString('utf8');
                if (!/^HTTP\/1\.1 101\b/m.test(head)) {
                    finish(new Error(`WebSocket handshake rejected: ${head.split('\r\n')[0]}`));
                    return;
                }
                handshakeDone = true;
                buffer = buffer.subarray(end + 4);
                open.write(encodeClientFrame(opcode, payload));
            }
            if (buffer.length < 2) return;
            const opcode0 = buffer[0] & 0x0F;
            if (opcode0 === 0x8) {
                finish(new Error('WebSocket closed by server before reply'));
                return;
            }
            const len0 = buffer[1] & 0x7F;
            let offset = 2;
            let length = len0;
            if (len0 === 126) {
                if (buffer.length < 4) return;
                length = buffer.readUInt16BE(2);
                offset = 4;
            } else if (len0 === 127) {
                if (buffer.length < 10) return;
                const high = buffer.readUInt32BE(2);
                const low = buffer.readUInt32BE(6);
                if (high > 0) {
                    finish(new Error('WebSocket frame too large'));
                    return;
                }
                length = low;
                offset = 10;
            }
            if (buffer.length < offset + length) return;
            const replyPayload = buffer.subarray(offset, offset + length);
            if (opcode0 !== expectOpcode) {
                finish(new Error(`unexpected WebSocket reply opcode: ${opcode0}`));
                return;
            }
            finish(null, { opcode: opcode0, payload: Buffer.from(replyPayload) });
        });
    });
}

/** 单次握手 + 发一帧 + 等待指定 opcode 的应答帧，读完即断开。 */
export function wsRoundTrip(
    rawUrl: string,
    opcode: number,
    payload: Buffer,
    expectOpcode: number,
    timeoutMs: number,
): Promise<{ opcode: number, payload: Buffer }> {
    return wsExchange(rawUrl, opcode, payload, expectOpcode, timeoutMs, 0)
        .then(({ opcode: op, payload: buf }) => ({ opcode: op, payload: buf }));
}

/** 发 PING（opcode 0x09）并等待 PONG（opcode 0x0a）。 */
export function wsPing(url: string, payload: string, timeoutMs: number): Promise<Buffer> {
    return wsRoundTrip(url, 0x9, Buffer.from(payload, 'utf8'), 0xA, timeoutMs).then(reply => reply.payload);
}

/** 订阅型 PING：收到 PONG 后保持连接直到调用 close() 或超时，确保网关维持 guid 会话。 */
export function wsSubscribe(
    url: string,
    payload: string,
    timeoutMs: number,
    maxHoldMs = 150_000,
): Promise<{ close: () => void }> {
    return wsExchange(url, 0x9, Buffer.from(payload, 'utf8'), 0xA, timeoutMs, maxHoldMs)
        .then(({ close }) => ({ close }));
}
