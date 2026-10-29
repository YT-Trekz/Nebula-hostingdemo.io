#!/bin/sh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is niet gevonden. Installeer Node 22.13 of nieuwer (https://nodejs.org)."
  exit 1
fi

node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22 || (a===22 && b<13)) process.exit(1)" || {
  echo "Je Node.js is te oud. Je hebt 22.13 of nieuwer nodig."
  exit 1
}

echo "Nebula start op http://127.0.0.1:3000 (alleen op deze pc)."
exec node server.js
