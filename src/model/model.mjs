import mongoose from "mongoose";

// initialize connection string variable
const uri  = process.env.CONNECTION_URL || "mongodb://localhost:27017/myapp";

// connect the database with the server using mongooze
export const connection_mongo = async ()=>{
    try {
        await mongoose.connect(uri ,
            {
                timeoutMS:500
            }
        );
        console.log("The database is connected.");             
        
    } catch (error) {
        console.log(`The database is not connected with the error : ${error}`)
        
    }
    
}


 