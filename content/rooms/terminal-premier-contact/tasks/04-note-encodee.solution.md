```bash
cd ~/mission
cat note-collegue.txt                 # bloc de caractères A-Z a-z 0-9 + /
tail -n +3 note-collegue.txt | base64 -d
```

Le message décodé indique l'hôte `intranet.lab` et le code : `MJH{b4s364_n_3st_p4s_du_ch1ffr3m3nt}`.
