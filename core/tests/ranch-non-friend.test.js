const test = require('node:test');
const assert = require('node:assert/strict');

const { isNonFriendRanchError, isSkippableFriendEntryError } = require('../dist/services/ranch/automation');

function gatewayError(serviceName, methodName, code, errorMessage) {
    return Object.assign(new Error(`${serviceName}.${methodName} 错误: code=${code} ${errorMessage}`), {
        name: 'GatewayError',
        serviceName,
        methodName,
        code,
        errorMessage,
    });
}

test('GetRanchDetail 1045216 非好友错误被识别并可跳过拉黑', () => {
    const err = gatewayError('gamepb.animalpb.AnimalService', 'GetRanchDetail', 1045216, '你们还不是好友，无法进行此操作');
    assert.equal(isNonFriendRanchError(err), true);
    assert.equal(isSkippableFriendEntryError(err), true);
});

test('EnterHomestead 1002002 非好友错误被识别并可跳过拉黑', () => {
    const err = gatewayError('gamepb.visitpb.VisitService', 'EnterHomestead', 1002002, '你们不是你的好友');
    assert.equal(isNonFriendRanchError(err), true);
    assert.equal(isSkippableFriendEntryError(err), true);
});

test('EnterHomestead 其它网关错误跳过本次拜访但不拉黑', () => {
    const err = gatewayError('gamepb.visitpb.VisitService', 'EnterHomestead', 1002099, '对方农场正在维护');
    assert.equal(isNonFriendRanchError(err), false);
    assert.equal(isSkippableFriendEntryError(err), true);
});

test('非 GatewayError 或无关服务错误不吞掉', () => {
    assert.equal(isNonFriendRanchError(new Error('network timeout')), false);
    assert.equal(isSkippableFriendEntryError(new Error('network timeout')), false);
    const other = gatewayError('gamepb.plantpb.PlantService', 'Harvest', 1000001, '参数错误');
    assert.equal(isNonFriendRanchError(other), false);
    assert.equal(isSkippableFriendEntryError(other), false);
});
