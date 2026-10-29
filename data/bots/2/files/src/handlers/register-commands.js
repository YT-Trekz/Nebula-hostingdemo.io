require('dotenv').config();
const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');

const commands = [];
const commandsPath = path.join(process.cwd(), 'src', 'commands');

// 🔥 functie om subfolders te lezen
function readCommands(dir) {
  const files = fs.readdirSync(dir);

  for (const file of files) {
    const fullPath = path.join(dir, file);
    const stat = fs.lstatSync(fullPath);

    if (stat.isDirectory()) {
      readCommands(fullPath);
    } else if (file.endsWith('.js')) {
      const command = require(fullPath);

      if (!command.name || !command.description) {
        console.log("❌ Ongeldig command bestand:", fullPath);
        continue; // 🔥 GA DOOR NAAR VOLGENDE BESTAND
      }

      commands.push({
        name: command.name,
        description: command.description,
        options: command.options || [],
      });
    }
  }
}

readCommands(commandsPath);

console.log("Commands gevonden:", commands.map(c => c.name));

const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);

(async () => {
  try {
    console.log('Bezig met registreren van guild slash commands...');

    await rest.put(
      Routes.applicationGuildCommands(
        process.env.CLIENT_ID,
        process.env.GUILD_ID
      ),
      { body: commands }
    );

    console.log('Succes! Alle guild commands zijn geregistreerd.');
  } catch (error) {
    console.error(error);
  }
})();