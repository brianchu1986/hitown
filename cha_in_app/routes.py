from flask import (
    Blueprint,
    render_template,
    current_app,
    flash,
    url_for,
    session,
    redirect,
    request,
    jsonify,
)
from bson.objectid import ObjectId
import uuid
import time
import json
import base64
import pandas as pd
import numpy as np

from passlib.hash import pbkdf2_sha256
from dataclasses import asdict

import datetime as dt
import random

import cha_in_app.constant as constant


pages = Blueprint(
    "pages", __name__, template_folder="templates", static_folder="static"
)

app = current_app


@pages.route("/", methods=["GET"])
def index():
    return render_template("index.html", categories=constant.categories)


@pages.route("/menu/<string:category>", methods=["GET"])
def menu(category):
    menu_cursors = app.db.menu.find({"category": category})
    menus = [c for c in menu_cursors]
    for menu in menus:
        if menu.get("image_name") == "cha_in_round_logo":
            menu["display_image"] = url_for(
                "static", filename="image/cha_in_round_logo.png"
            )
        else:
            image_cursor = app.db.menu_images.find_one({"_id": menu.get("image_id")})
            menu["display_image"] = image_cursor.get("image_base64").decode("utf-8")

    return render_template(
        "menu.html", categories=constant.categories, category=category, menus=menus
    )
