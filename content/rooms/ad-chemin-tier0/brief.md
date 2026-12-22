**Ticket SEC-AD-2026-19 : un compte du support peut-il devenir administrateur du domaine ?**

Chez **Novalis** (fictive), le compte `l.perrin` du support a été hameçonné. Le mot de passe est changé, mais la direction veut savoir **jusqu'où l'attaquant aurait pu aller**.

L'onglet **Graphe AD** affiche une collecte de l'annuaire, comme le ferait BloodHound :

- un **nœud** est un compte, un groupe, une machine, une stratégie (GPO) ou le domaine ;
- une **relation** orientée se lit « A peut agir sur B » ;
- le **Tier 0** regroupe ce qui donne le contrôle de tout le domaine.

Un chemin d'attaque est une suite de relations du compte compromis au Tier 0. Tu n'as pas à le parcourir : on te demande de le **couper**.

> `SRV-PAIE-01` est **hors périmètre**. La case « Éviter le hors-périmètre » l'exclut du calcul.
