from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from api.questions import router as question_router
from api.auth import router as auth_router

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5174",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(question_router, tags=["Question"])
app.include_router(auth_router, tags=["Auth"])
