```bash
curl -i http://intranet.lab:8080/              # commentaire HTML sur les archives
curl -s http://intranet.lab:8080/robots.txt    # Disallow: /archives/
curl -s http://intranet.lab:8080/archives/     # liste procedure-2026.txt
curl -s http://intranet.lab:8080/archives/procedure-2026.txt
```

Réponse : `MJH{r0b0ts_txt_n_3st_p4s_un_c0ntr0l3_d_4cc3s}`.
