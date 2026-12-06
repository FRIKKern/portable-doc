module example.com/app

go 1.22

require example.com/lib v1.2.3

replace example.com/private => https://deploy:@@password@@@git.example.com/private v1.0.0
