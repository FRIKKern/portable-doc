# Deploy settings.
export API_KEY := "@@api-key@@"
password := "@@password@@"
db_pass := "@@tap-password@@"
db_url := "postgres://app:@@dsn-password@@@db.example.com:5432/app"

# Ship it.
deploy:
    curl -H "Authorization: Bearer @@jwt@@" {{db_url}}
