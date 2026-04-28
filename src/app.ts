import express, { type NextFunction, type Request, type Response } from 'express'
import cors from 'cors'

import apiRoutes from './routes/index.routes.js'
import errorHandler from './middlewares/globalErrorHandler.middleware.js'
import { ApiResponse } from './utils/apiResponse.js'

const app = express()

app.use(cors())

app.use(express.json())

app.use(express.urlencoded({ extended: true }))

app.use('/api/v1' , apiRoutes)

app.use((req: Request, res: Response, next: NextFunction) => {
  res.status(404).json(new ApiResponse(404, 'Route Not Found'));
});

app.use(errorHandler);

export default app