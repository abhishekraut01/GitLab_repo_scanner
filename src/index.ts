import app from "./app.js";
import { prisma } from "./db/index.js";
const PORT = process.env.PORT

const start = async () => {
    await prisma.$connect();
    console.log("Database connected")
    app.listen(PORT, () => {
        console.log("Server is running on port", PORT)
    })
}

start().catch(console.error)