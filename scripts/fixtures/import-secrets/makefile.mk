# Build and deploy.
API_TOKEN ?= @@github-token@@ # The token deploy uses
DB_PASSWORD := @@password@@
DB_PWD := @@tap-password@@
CI_DB_PASS ?= @@plain-password@@
AWS_ACCESS_KEY_ID = @@aws-key@@
DATABASE_URL = postgres://app:@@dsn-password@@@db.example.com:5432/app
CLIENT_SECRET = @@client-secret@@

deploy: build ## Ship it
	curl -H "Authorization: Bearer @@jwt@@" $(DATABASE_URL)

.PHONY: deploy
MIRROR = https://u:pa/@@session-id@@@mirror.example.com/x?token=@@cookie@@
