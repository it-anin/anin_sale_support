@echo off
:: Keep this file in CRLF format for Windows Task Scheduler.
title Promotion Agent
chcp 65001 > nul
cd /d "%~dp0"

:loop
node promotion-agent.mjs
echo [%date% %time%] Promotion Agent stopped (exit code %errorlevel%) - restarting in 10 seconds...
ping -n 11 127.0.0.1 > nul
goto loop
