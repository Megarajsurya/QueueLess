import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimateWait,formatToken,serviceSummary} from '../queue.js';
test('formats token with service prefix',()=>assert.equal(formatToken('accounts',12),'AC-012'));
test('empty queue has zero wait',()=>assert.equal(estimateWait(0,5),0));
test('includes person receiving service',()=>assert.equal(estimateWait(2,5,true),15));
test('queue summary counts active entries',()=>assert.deepEqual(
  (({waiting,serving,estimatedWait})=>({waiting,serving,estimatedWait}))(serviceSummary('accounts',[{status:'waiting'},{status:'serving',code:'AC-001'},{status:'completed'}])),
  {waiting:1,serving:'AC-001',estimatedWait:16}));
