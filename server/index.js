import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {User,Ticket,Counter} from './models.js';
import {SERVICES,ACTIVE,formatToken,serviceSummary,estimateWait} from './queue.js';

const {MONGODB_URI,JWT_SECRET,ADMIN_EMAIL,ADMIN_PASSWORD} = process.env;
if (!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length < 32) throw new Error('Set MONGODB_URI and JWT_SECRET (at least 32 characters).');
const origins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(s=>s.trim());
const corsOptions={origin:(origin,cb)=>cb(null,!origin||origins.includes(origin)),methods:['GET','POST','PATCH'],allowedHeaders:['Content-Type','Authorization']};
const app=express(), http=createServer(app), io=new Server(http,{cors:corsOptions});
app.set('trust proxy',1);
app.use(helmet(),cors(corsOptions),express.json({limit:'16kb'}));
app.use('/api', rateLimit({windowMs:60_000,limit:180,standardHeaders:'draft-7',legacyHeaders:false}));
app.use('/api/auth',rateLimit({windowMs:15*60_000,limit:30,standardHeaders:'draft-7',legacyHeaders:false}));
const fail=(res,status,message)=>res.status(status).json({message});
const publicUser = u=>({id:String(u._id),name:u.name,email:u.email,role:u.role});
const sign=u=>jwt.sign({sub:String(u._id)},JWT_SECRET,{expiresIn:'8h',algorithm:'HS256'});
const auth=async(req,res,next)=>{
  try{
    const token=req.headers.authorization?.startsWith('Bearer ')&&req.headers.authorization.slice(7);
    if(!token)return fail(res,401,'Please sign in.');
    const payload=jwt.verify(token,JWT_SECRET,{algorithms:['HS256']});
    req.user=await User.findById(payload.sub);
    if(!req.user)return fail(res,401,'Please sign in.');
    next();
  }catch{return fail(res,401,'Session expired. Please sign in again.');}
};
const admin=(req,res,next)=>req.user.role==='admin'?next():fail(res,403,'Staff access only.');
const refresh=()=>io.emit('queue:updated');
const validService=s=>typeof s==='string'&&Object.hasOwn(SERVICES,s);
const ticketId=(req,res,next)=>mongoose.isValidObjectId(req.params.id)?next():fail(res,400,'Invalid ticket ID.');
const emailValid=s=>typeof s==='string'&&s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
app.get('/health',(_,res)=>res.status(mongoose.connection.readyState===1?200:503).json({status:mongoose.connection.readyState===1?'ok':'unavailable'}));
app.post('/api/auth/register',async(req,res)=>{
  const {name,email,password}=req.body||{};
  if(typeof name!=='string'||name.trim().length<2||name.length>80||!emailValid(email)||typeof password!=='string'||password.length<8||password.length>72)return fail(res,400,'Enter a valid name, email and password (8–72 characters).');
  try{
    const user=await User.create({name,email:email.trim().toLowerCase(),passwordHash:await bcrypt.hash(password,12)});
    res.status(201).json({token:sign(user),user:publicUser(user)});
  }catch(e){if(e.code===11000)return fail(res,409,'An account already exists with this email.');throw e;}
});
app.post('/api/auth/login',async(req,res)=>{
  const {email,password}=req.body||{};
  if(!emailValid(email)||typeof password!=='string'||password.length>72)return fail(res,400,'Enter a valid email and password.');
  const user=await User.findOne({email:email.trim().toLowerCase()}).select('+passwordHash');
  if(!user||!await bcrypt.compare(password,user.passwordHash))return fail(res,401,'Incorrect email or password.');
  res.json({token:sign(user),user:publicUser(user)});
});
app.get('/api/me',auth,(req,res)=>res.json(publicUser(req.user)));
app.get('/api/services',async(_,res)=>{
  const tickets=await Ticket.find({status:{$in:ACTIVE}}).select('service status code').lean();
  res.json(Object.keys(SERVICES).map(s=>serviceSummary(s,tickets.filter(t=>t.service===s))));
});
app.get('/api/tickets/mine',auth,async(req,res)=>{
  const tickets=await Ticket.find({user:req.user._id}).sort({createdAt:-1}).limit(100).lean();
  const active=await Ticket.find({status:{$in:ACTIVE}}).select('service number status').lean();
  res.json(tickets.map(t=>{
    const ahead=t.status==='waiting'?active.filter(o=>o.service===t.service&&o.status==='waiting'&&o.number<t.number).length:0;
    const serving=active.some(o=>o.service===t.service&&o.status==='serving');
    return {...t,ahead,estimatedWait:t.status==='waiting'?estimateWait(ahead,SERVICES[t.service].minutes,serving):0};
  }));
});
app.post('/api/tickets',auth,async(req,res)=>{
  const {service}=req.body||{};
  if(!validService(service))return fail(res,400,'Choose a valid service.');
  if(req.user.role!=='customer')return fail(res,403,'Staff accounts cannot book tokens.');
  if(await Ticket.exists({user:req.user._id,service,active:true}))return fail(res,409,'You already have an active token for this service.');
  const counter=await Counter.findOneAndUpdate({_id:service},{$inc:{seq:1}},{upsert:true,new:true});
  try{
    const ticket=await Ticket.create({user:req.user._id,service,number:counter.seq,code:formatToken(service,counter.seq)});
    refresh();res.status(201).json(ticket);
  }catch(e){if(e.code===11000)return fail(res,409,'You already have an active token for this service.');throw e;}
});
app.patch('/api/tickets/:id/cancel',auth,ticketId,async(req,res)=>{
  const ticket=await Ticket.findOneAndUpdate({_id:req.params.id,user:req.user._id,status:'waiting'},{$set:{status:'cancelled',active:false,endedAt:new Date()}},{new:true});
  if(!ticket)return fail(res,409,'Only your own waiting tokens can be cancelled.');
  refresh();res.json(ticket);
});
app.get('/api/admin/queue',auth,admin,async(_,res)=>{
  const tickets=await Ticket.find().sort({createdAt:-1}).limit(250).populate('user','name').lean();
  const active=await Ticket.find({status:{$in:ACTIVE}}).sort({number:1}).populate('user','name').lean();
  const counts=await Ticket.aggregate([{$group:{_id:'$status',count:{$sum:1}}}]);
  res.json({active,tickets,counts:Object.fromEntries(counts.map(c=>[c._id,c.count]))});
});
app.post('/api/admin/next',auth,admin,async(req,res)=>{
  const {service}=req.body||{};
  if(!validService(service))return fail(res,400,'Choose a valid service.');
  if(await Ticket.exists({service,status:'serving'}))return fail(res,409,'Complete or skip the current token first.');
  try {
    const ticket=await Ticket.findOneAndUpdate({service,status:'waiting'},{$set:{status:'serving',startedAt:new Date()}},{sort:{number:1},new:true});
    if(!ticket)return fail(res,404,'No waiting tokens.');
    refresh();res.json(ticket);
  }catch(e){if(e.code===11000)return fail(res,409,'Another staff member already called a token.');throw e;}
});
app.patch('/api/admin/tickets/:id',auth,admin,ticketId,async(req,res)=>{
  const {status}=req.body||{};
  if(!['completed','skipped'].includes(status))return fail(res,400,'Choose complete or skip.');
  const ticket=await Ticket.findOneAndUpdate({_id:req.params.id,status:'serving'},{$set:{status,active:false,endedAt:new Date()}},{new:true});
  if(!ticket)return fail(res,409,'This token is no longer being served.');
  refresh();res.json(ticket);
});
app.use((_,res)=>fail(res,404,'Not found.'));
app.use((err,req,res,next)=>{
  console.error(err.name,err.code||'',err.message?.slice(0,120));
  if(err.type==='entity.parse.failed')return fail(res,400,'Invalid JSON.');
  if(err.name==='ValidationError')return fail(res,400,'Invalid input.');
  return fail(res,500,'Something went wrong. Please try again.');
});
await mongoose.connect(MONGODB_URI);
await Promise.all([User.init(),Ticket.init(),Counter.init()]);
await Counter.bulkWrite(Object.keys(SERVICES).map(service=>({updateOne:{filter:{_id:service},update:{$setOnInsert:{seq:0}},upsert:true}})));
if(ADMIN_EMAIL&&ADMIN_PASSWORD){
  if(!emailValid(ADMIN_EMAIL)||ADMIN_PASSWORD.length<12||ADMIN_PASSWORD.length>72)throw new Error('Admin email must be valid and password must contain 12–72 characters.');
  const existing=await User.findOne({email:ADMIN_EMAIL.toLowerCase()});
  if(!existing)await User.create({name:'QueueLess Staff',email:ADMIN_EMAIL.toLowerCase(),passwordHash:await bcrypt.hash(ADMIN_PASSWORD,12),role:'admin'});
  else if(existing.role!=='admin')throw new Error('Admin email is already registered as a customer.');
}
http.listen(process.env.PORT||4000,'0.0.0.0',()=>console.log('QueueLess API ready'));
