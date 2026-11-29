import { Router } from "express";
import { addCreator, getCreators } from "../controllers/mediaController.mjs";


const creator_router = Router();

creator_router.post("/Creators/Create" , addCreator)
creator_router.get("/Creators" , getCreators)


export default creator_router