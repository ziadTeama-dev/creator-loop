import express from "express"
import { connection_mongo } from "./model/model.mjs"
import creator_router from "./routers/creatorRouter.mjs";

const app = express()
const port = 3000 || process.env.PORT


await connection_mongo();

app.use(creator_router)
app.listen(port, () => console.log(`Server is listening on port ${port}!`))