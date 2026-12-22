1. Filtre `http.request.method == "POST"` → un paquet : `POST /upload HTTP/1.1` (flux TCP 5).
2. Sélectionner le paquet → **Suivre le flux TCP** :

```
POST /upload HTTP/1.1
Host: files.cdn-sync-update.lab
…
Content-Disposition: form-data; name="file"; filename="paie_2026_T4.7z"
Content-Type: application/x-7z-compressed
```

3. La réponse du serveur : `HTTP/1.1 200 OK` … `{"status":"stored","id":42}`.

Réponse : **paie_2026_T4.7z**.
