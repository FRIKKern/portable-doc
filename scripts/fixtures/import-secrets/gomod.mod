module example.com/app

go 1.22

// Mirror: https://deploy:@@password@@@proxy.example.com/go
require example.com/lib v1.2.3 // GOPROXY_TOKEN=@@github-token@@
// DB_PASSWORD = @@api-key@@
// API_KEY="@@client-secret@@ more"

replace example.com/private => https://deploy:@@tap-password@@@git.example.com/private v1.0.0
require example.com/other v1.0.0 // TODO: API_KEY=@@npm-token@@ x=1;token=@@query-token@@ deploy:@@plain-password@@@git.example.com
require example.com/third v1.0.0 // fetch https://ghp_@@aws-key@@@github.com/org/mod@main creds: password: @@session-id@@
require example.com/fourth v1.0.0 // GOPROXY=https://u:@@response-password@@@p1,https://u:@@raw-body-password@@@p2|direct
