@echo off
rem Opens the terminal straight from the file, without the local server.
rem Google Drive sign-in (Release 2) does not work in this mode.
start "" "%~dp0dist\index.html"
