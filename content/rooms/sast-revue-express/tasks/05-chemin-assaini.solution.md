```python
@app.route("/api/exports/<nom>")
def telecharger_export(nom):
    fichier = secure_filename(nom)          # assainissement
    return send_file(os.path.join(EXPORT_DIR, fichier))
```

Réponse : **secure_filename**.
