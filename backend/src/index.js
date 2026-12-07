require('dotenv').config();

const express = require("express")
const dotenv = require("dotenv")
const http = require("http")
const { default: mongoose } = require("mongoose")
const { Server } = require("socket.io")
const routes = require("./routes")
const cors = require("cors")
const bodyParser = require("body-parser")
const cookieParser = require("cookie-parser")
const registerChatSocket = require("./socket/chatSocket")
const { registerNotificationSocket } = require("./socket/notificationSocket")
const PaymentController = require("./controllers/PaymentController")
const { startPaymentOutboxWorker } = require("./services/PaymentOutboxWorker")
const { startPaymentExpirationWorker } = require("./services/PaymentExpirationWorker")
const compression = require("compression")
dotenv.config()

const app = express()
app.use(compression())
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
const port = process.env.PORT || 3001

app.use(cookieParser())

// Tập hợp các origin được phép (bao gồm cả Ngrok URL và CLIENT_URL từ Vercel nếu có)
const allowedOrigins = ['http://localhost:3000'];
if (process.env.NGROK_URL && process.env.NGROK_URL.trim()) {
    allowedOrigins.push(process.env.NGROK_URL.trim());
}
if (process.env.CLIENT_URL && process.env.CLIENT_URL.trim()) {
    // Xoá bỏ dấu '/' ở cuối (nếu có) để tránh lỗi CORS do dư ký tự
    let clientUrl = process.env.CLIENT_URL.trim();
    if (clientUrl.endsWith('/')) {
        clientUrl = clientUrl.slice(0, -1);
    }
    allowedOrigins.push(clientUrl);
}

app.use(cors({
    origin: (origin, callback) => {
        // Cho phép requests không có origin (Postman, PayOS webhook, curl)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        callback(new Error(`CORS blocked: ${origin}`));
    },
    credentials: true,
}));
app.use(bodyParser.json())


routes(app);

mongoose.connect(`${process.env.MONGO_DB}`)
    .then(() => {
        console.log("Connected succesfully!")
        startPaymentOutboxWorker(io)
        startPaymentExpirationWorker()
    })
    .catch((err) => {
        console.log(err)
    })

const server = http.createServer(app)
const io = new Server(server, {
    cors: {
        origin: allowedOrigins,
        credentials: true,
    },
})

// Gắn io vào PaymentController để push real-time khi nhận webhook
PaymentController.setIo(io);

registerChatSocket(io)
registerNotificationSocket(io)

server.listen(port, '0.0.0.0', () => {
    console.log("Server is running on port: " + port)
})
