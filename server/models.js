import mongoose from 'mongoose';
const {Schema} = mongoose;
const userSchema = new Schema({
  name:{type:String,required:true,trim:true,maxlength:80},
  email:{type:String,required:true,unique:true,lowercase:true,trim:true},
  passwordHash:{type:String,required:true,select:false},
  role:{type:String,enum:['customer','admin'],default:'customer'}
},{timestamps:true});
const ticketSchema = new Schema({
  user:{type:Schema.Types.ObjectId,ref:'User',required:true},
  service:{type:String,required:true},
  number:{type:Number,required:true},
  code:{type:String,required:true,unique:true},
  status:{type:String,enum:['waiting','serving','completed','cancelled','skipped'],default:'waiting'},
  active:{type:Boolean,default:true},
  startedAt:Date, endedAt:Date
},{timestamps:true});
ticketSchema.index({user:1, service:1},{unique:true,partialFilterExpression:{active:true}});
ticketSchema.index({service:1,status:1},{unique:true,partialFilterExpression:{status:'serving'}});
ticketSchema.index({service:1,status:1,number:1});
const counterSchema = new Schema({_id:String,seq:{type:Number,default:0}});
export const User = mongoose.model('User',userSchema);
export const Ticket = mongoose.model('Ticket',ticketSchema);
export const Counter = mongoose.model('Counter',counterSchema);
