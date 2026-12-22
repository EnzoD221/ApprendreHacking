"""Portail RH « Congés » — API interne (code FICTIF destiné à l'entraînement à la revue de code)."""
import hashlib
import os
import sqlite3
import subprocess

from flask import Flask, jsonify, request, send_file
from werkzeug.utils import secure_filename

app = Flask(__name__)
DB_PATH = os.environ.get("CONGES_DB", "conges.db")
TABLE_AUDIT = "audit_log"
EXPORT_DIR = "/srv/exports"


def db():
    return sqlite3.connect(DB_PATH)


@app.route("/api/demandes")
def lister_demandes():
    matricule = request.args.get("matricule", "")
    cur = db().cursor()
    cur.execute(f"SELECT id, debut, fin, statut FROM demandes WHERE matricule = '{matricule}'")
    return jsonify(cur.fetchall())


@app.route("/api/demandes/<int:demande_id>")
def detail_demande(demande_id):
    cur = db().cursor()
    cur.execute("SELECT id, debut, fin, statut FROM demandes WHERE id = ?", (demande_id,))
    return jsonify(cur.fetchone())


@app.route("/api/stats")
def statistiques():
    cur = db().cursor()
    cur.execute(f"SELECT COUNT(*) FROM {TABLE_AUDIT}")
    return jsonify({"evenements": cur.fetchone()[0]})


@app.route("/api/diagnostic")
def diagnostic():
    hote = request.args.get("hote", "127.0.0.1")
    sortie = subprocess.run(f"ping -c 1 {hote}", shell=True, capture_output=True, text=True)
    return jsonify({"sortie": sortie.stdout})


@app.route("/api/exports/<nom>")
def telecharger_export(nom):
    fichier = secure_filename(nom)
    return send_file(os.path.join(EXPORT_DIR, fichier))


def hacher_mot_de_passe(mot_de_passe):
    return hashlib.md5(mot_de_passe.encode()).hexdigest()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
