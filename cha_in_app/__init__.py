import os
from flask import Flask
from pymongo import MongoClient
from dotenv import load_dotenv

from cha_in_app.routes import pages

load_dotenv()


def create_app():
    app = Flask(__name__)
    app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY")
    app.config["AES_256_SECRET_KEY"] = os.environ.get("AES_256_SECRET_KEY")
    app.config["MONGODB_URI"] = os.environ.get("MONGODB_URI")
    app.db = MongoClient(app.config["MONGODB_URI"]).cha_in_app

    app.register_blueprint(pages)
    return app
