import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
const uri=process.env.TEST_MONGODB_URI;
test('real MongoDB: registration, login, concurrency, queue lifecycle and access control',{skip:!uri,timeout:60_000},async()=>{
  const db='queueless_test_'+randomUUID().replaceAll('-','');
  const target=new URL(uri);target.pathname='/'+db;
  const port=process.env.TEST_PORT||'4499';
  const email='admin@test.example',password='strong-test-password';
  const child=spawn(process.execPath,['index.js'],{cwd:new URL('..',import.meta.url),env:{...process.env,MONGODB_URI:target.href,PORT:port,JWT_SECRET:'integration-test-secret-12345678901234567890',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,CLIENT_ORIGIN:'http://localhost:5173'},stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
  const base='http://127.0.0.1:'+port;
  async function api(path,method='GET',body,token){const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()}}
  try{
    let healthy=false;
    for(let i=0;i<80;i++){try{healthy=(await api('/health')).status===200;if(healthy)break}catch{}await new Promise(r=>setTimeout(r,250))}
    assert.ok(healthy,logs);
    const register=async(name)=>api('/api/auth/register','POST',{name,email:name+'@test.example',password:'customer-password'});
    const a=await register('Alice'),b=await register('Bob');
    assert.equal(a.status,201);assert.equal(b.status,201);
    assert.equal((await api('/api/auth/register','POST',{name:'Alice',email:'alice@test.example',password:'customer-password'})).status,409);
    const staff=await api('/api/auth/login','POST',{email,password});assert.equal(staff.status,200);
    const ta=a.data.token,tb=b.data.token,ts=staff.data.token;
    assert.equal((await api('/api/admin/queue','GET',null,ta)).status,403);
    assert.equal((await api('/api/tickets','POST',{service:'bogus'},ta)).status,400);
    const tickets=await Promise.all([api('/api/tickets','POST',{service:'accounts'},ta),api('/api/tickets','POST',{service:'accounts'},ta)]);
    assert.deepEqual(tickets.map(t=>t.status).sort(),[201,409]);
    const first=tickets.find(t=>t.status===201).data;
    const second=await api('/api/tickets','POST',{service:'accounts'},tb);assert.equal(second.status,201);
    assert.notEqual(first.code,second.data.code);
    assert.equal((await api('/api/tickets/'+first._id+'/cancel','PATCH',{},tb)).status,409);
    const mine=await api('/api/tickets/mine','GET',null,tb);assert.equal(mine.data[0].ahead,1);
    const calls=await Promise.all([api('/api/admin/next','POST',{service:'accounts'},ts),api('/api/admin/next','POST',{service:'accounts'},ts)]);
    assert.deepEqual(calls.map(t=>t.status).sort(),[200,409]);
    assert.equal(calls.find(t=>t.status===200).data._id,first._id);
    assert.equal((await api('/api/admin/tickets/'+first._id,'PATCH',{status:'completed'},ts)).status,200);
    assert.equal((await api('/api/tickets/'+second.data._id+'/cancel','PATCH',{},tb)).status,200);
    const summary=await api('/api/services');assert.equal(summary.data.find(t=>t.id==='accounts').waiting,0);
  }finally{
    if(child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve));}const conn=await mongoose.createConnection(target.href).asPromise();await conn.dropDatabase();await conn.close();
  }
});
