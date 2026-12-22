// Service de notifications RH (code FICTIF destiné à l'entraînement à la revue de code).
const express = require('express');
const path = require('path');

const app = express();
app.use(express.json());

const API_TOKEN = 'mjh_live_9f8e7d6c5b4a39281706f5e4';

app.get('/apercu', (req, res) => {
  const { modele } = req.query;
  res.sendFile(path.join(__dirname, 'modeles', modele));
});

app.post('/calcul-solde', (req, res) => {
  const formule = req.body.formule;
  const resultat = eval(formule);
  res.json({ resultat });
});

function jetonReinitialisation() {
  return Math.random().toString(36).slice(2);
}

app.post('/notifier', async (req, res) => {
  await fetch('https://notify.exemple.lab/v1/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_TOKEN}` },
    body: JSON.stringify({ to: 'rh@exemple.lab', token: jetonReinitialisation() }),
  });
  res.status(202).end();
});

app.listen(3001, '127.0.0.1');
