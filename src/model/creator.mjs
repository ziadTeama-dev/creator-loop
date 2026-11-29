import mongoose from "mongoose";


const mediaSchema = new mongoose.Schema({
    creatorname:{
       type: String,
       require: true,
       length: 50
    },
    creatorinstegram:{
        type:String,
    },
    creatoremail:{
        type:String
    },

})


export const creator = mongoose.model("creatorSchema",mediaSchema)