terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

variable "db_password" {
  type    = string
  default = "@@password@@"
}

variable "license" {
  type      = string
  default   = "@@plain-password@@"
  sensitive = true
}

variable "database" {
  type    = object({ user = string, api_token = optional(string, "@@github-token@@") })
  default = { user = "app", api_token = "@@query-token@@" }
}

variable "deploy_private_key" {
  default = <<EOT
@@client-secret@@
EOT
}

variable "url" {
  type        = string
  description = "As in https://deploy:@@dsn-password@@@db.example.com/app"
  default     = "https://deploy:@@dsn-password@@@db.example.com/app"
}

output "token" {
  value = "@@npm-token@@"
}

provider "aws" {
  access_key = "@@aws-key@@"
  secret_key = "@@api-key@@"
}
