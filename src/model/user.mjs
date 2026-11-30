import mongoose from "mongoose";

const UserSchema = mongoose.Schema({
    username :{
        type:String,
        require:true,
        length:50,
        unique:true
    },
    pasword:{
        type:String,
        require:true,
        length:{
            min:8,
            max:50
        }
    },
    email:{
        type:String,
    },
    

}) 


export const User = mongoose.model("UserSchema" , UserSchema)