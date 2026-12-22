nmap -sn 10.10.20.0/28 --exclude 10.10.20.5 -oG pingsweep.gnmap
nmap -sS -sV -T3 --top-ports 1000 --exclude 10.10.20.5 -oN scan-1_top1000.nmap 10.10.20.0/28
searchsploit openssh 4.3
nmap -p- -T4 --min-rate 2000 -oN fullports.nmap 10.10.20.0/28
curl -sk https://10.10.20.9:8443/ | grep -i title
nmap -sS -sV -T3 -p 80,515,631,9100,2222,8443 -oN scan-2_rescan-cibles.nmap 10.10.20.7 10.10.20.9
ssh admin@10.10.20.5
ssh -p 2222 audit@10.10.20.9
