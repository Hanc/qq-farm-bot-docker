const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const pathToFile = relative => path.resolve(__dirname, '..', '..', relative);

test('gateway-worker 收到 close 指令时调用 network.cleanup 并正常退出', async () => {
    const workerPath = pathToFile('core/dist/session/gateway-worker.js');
    const port = new EventEmitter();
    const posted = [];
    port.postMessage = msg => posted.push(msg);

    const cleanupCalls = [];
    const fakeNetwork = {
        networkEvents: new EventEmitter(),
        cleanup: async reason => {
            cleanupCalls.push(reason);
        },
        getSessionTelemetry: () => ({ load: 0, heartbeatReplies: 0 }),
    };

    const originalLoad = Module._load;
    const originalExit = process.exit;
    const exitCodes = [];
    Module._load = function (request, parent, isMain) {
        if (request === 'node:worker_threads') return { parentPort: port };
        if (request === '../utils/network') return fakeNetwork;
        return originalLoad.call(this, request, parent, isMain);
    };
    process.exit = code => { exitCodes.push(code); };
    delete require.cache[workerPath];

    try {
        require(workerPath);
        port.emit('message', { id: 99, op: 'close', params: { reason: '测试正常下线' } });
        await new Promise(resolve => setTimeout(resolve, 30));
        assert.deepEqual(cleanupCalls, ['测试正常下线']);
        assert.deepEqual(posted, [{ id: 99, ok: true, result: {} }]);
        assert.deepEqual(exitCodes, [0]);
    } finally {
        Module._load = originalLoad;
        process.exit = originalExit;
        delete require.cache[workerPath];
    }
});

test('session-host 停止会话与关机时先发 close 再兜底 terminate', () => {
    const hostSource = fs.readFileSync(pathToFile('core/src/session/host.ts'), 'utf8');
    assert.match(hostSource, /this\.worker\.postMessage\(\{\s*op:\s*'close',\s*params:\s*\{\s*reason\s*\}\s*\}\)/);
    assert.match(hostSource, /this\.worker\.once\('exit',\s*done\)/);
    assert.match(hostSource, /this\.worker\.terminate\(\)/);
});
