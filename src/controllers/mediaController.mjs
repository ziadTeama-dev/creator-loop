import { creator } from "../model/creator.mjs"

export const getCreators = async(_ , res)=>{
    try {
        const creators = await creator.find()
        res.sendstatus(200).json({
            status:success,
            msg: "get all creators",
            data: creators
        })
        
    } catch (error) {
        console.log(`Something went wrong : ${error}`)
        
    }


} 

export const addCreator = async(req , res)=>{
    try {
         const body  = req.body
         const creator = await creator.create(body)
         res.status(201).json({
            status: success,
            msg: "creator has been created",
            data: creator
         })

        
    } catch (error) {
        console.log(`There is an error with the request or server ${error}`)
        
    }
}