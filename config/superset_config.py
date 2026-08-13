SQLALCHEMY_DATABASE_URI = "postgresql+psycopg2://superset:superset123@db:5432/superset"
SECRET_KEY = "ezest_secret_key_change_in_prod"
REDIS_HOST = "redis"
REDIS_PORT = 6379

import requests
from flask import Blueprint, jsonify, request

ai_proxy = Blueprint("ai_proxy", __name__)


def _forward_to_backend(backend_path):
    if request.method == "OPTIONS":
        resp = jsonify({})
        resp.headers["Access-Control-Allow-Origin"] = "*"
        resp.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
        return resp, 200
    try:
        resp = requests.post(
            f"http://backend:8000{backend_path}",
            json=request.get_json(force=True, silent=True) or {},
            timeout=15,
        )
        return jsonify(resp.json()), resp.status_code
    except Exception as exc:
        return jsonify({"annotation": None, "error": str(exc)}), 502


@ai_proxy.route("/ai/annotate", methods=["POST", "OPTIONS"])
def ai_annotate():
    return _forward_to_backend("/annotate")


@ai_proxy.route("/ai/annotate-period", methods=["POST", "OPTIONS"])
def ai_annotate_period():
    return _forward_to_backend("/annotate-period")


def ai_app_mutator(app):
    app.register_blueprint(ai_proxy)
    csrf_protect = app.extensions.get("csrf")
    if csrf_protect is not None:
        csrf_protect.exempt(ai_annotate)
        csrf_protect.exempt(ai_annotate_period)
    return app


FLASK_APP_MUTATOR = ai_app_mutator
