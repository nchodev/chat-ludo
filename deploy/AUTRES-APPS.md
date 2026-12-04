# Héberger une autre app sur le serveur de LuChat

Chaque app a **son propre dossier, ses propres conteneurs et son propre déploiement**.
Elle partage seulement la porte d'entrée HTTPS de LuChat (Caddy), qui lui obtient son certificat automatiquement.

```
Internet ──► Caddy (LuChat) ──┬─► luchat-web / luchat-server / luchat-admin   (réseau interne de LuChat)
                              └─► monapp-web, autreapp-api…                     (réseau partagé « proxy »)
```

## 1. Le domaine

Chez le registrar, un enregistrement **A** vers `78.24.248.142` :
`monapp.com` ou `shop.luchat.win`.

## 2. L'app, dans son propre dossier

Sur le serveur, par exemple `/root/monapp`, avec son `docker-compose.yml` :

```yaml
services:
  web:
    build: .
    restart: unless-stopped
    expose:
      - "8080"            # le port où l'app écoute (jamais « ports: », Caddy s'en charge)
    networks:
      default:
      proxy:
        aliases:
          - monapp-web    # nom UNIQUE sur tout le serveur : c'est celui que Caddy appelle

networks:
  proxy:
    external: true        # le réseau partagé, créé par LuChat
```

Règles :
- **Pas de `ports:`** : les ports 80 et 443 appartiennent à Caddy. L'app reste invisible de l'extérieur sauf par Caddy.
- **Un nom unique** (`monapp-web`, pas `web`) : plusieurs apps sur le réseau partagé ne doivent pas avoir le même nom.
- Une base de données de l'app reste sur son réseau `default`, **pas** sur `proxy` : seul le service web doit être joignable par Caddy.

Puis : `cd /root/monapp && docker compose up -d --build`

## 3. Le site dans Caddy

Un fichier par site dans `/srv/caddy-sites/`, par exemple `/srv/caddy-sites/monapp.caddy` :

```
monapp.com {
	encode zstd gzip
	reverse_proxy monapp-web:8080
}
```

Puis recharger Caddy (sans coupure pour LuChat) :

```sh
cd /root/chat-ludo && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
```

Le certificat HTTPS est obtenu dans la minute qui suit, si le DNS pointe déjà vers le serveur.

## À ne pas faire

- Lancer une autre app **depuis le dossier de LuChat** : le déploiement de LuChat (`--remove-orphans`) la supprimerait.
- Modifier le `Caddyfile` de LuChat pour une autre app : il est remis à zéro à chaque déploiement. Les sites des autres apps vont dans `/srv/caddy-sites/`.
- Une faute dans un fichier `.caddy` fait échouer le rechargement : Caddy garde alors l'ancienne configuration et LuChat continue de tourner. Lire le message d'erreur, corriger, recharger.

## Ressources

Le serveur a 4 cœurs, 8 Go de mémoire et environ 100 Go de disque libres ; LuChat en utilise environ 350 Mo.
Garder environ 2 Go de mémoire libres pour LuChat et ses déploiements.
