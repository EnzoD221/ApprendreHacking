**CWE-78**, *OS Command Injection*. Avec `shell=True`, la chaîne est interprétée par `/bin/sh` : `?hote=127.0.0.1;id` exécute une seconde commande avec les droits de l'application.

Correctif en deux temps :
1. **Pas de shell** : `subprocess.run(["ping", "-c", "1", hote], shell=False, timeout=5)`, pour que les arguments ne soient plus interprétés ;
2. **Validation** par liste blanche : `ipaddress.ip_address(hote)` ou un nom d'hôte conforme, sinon `400`.

Le second point compte même sans shell : une valeur commençant par `-` pourrait être lue comme une option (*argument injection*, CWE-88).
