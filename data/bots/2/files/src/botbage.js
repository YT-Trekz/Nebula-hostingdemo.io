require('dotenv').config();
const { REST, Routes } = require('discord.js');

const commands = [
    {
        name: 'badge',
        description: 'Shows the bot developer badge.',
    },
];

const rest = new REST({
    version: '10'
}).setToken(process.env.TOKEN);

(async () => {
    try {
        console.log('Bezig met het registreren van GLOBALE slash commands...');

        // We gebruiken nu Routes.applicationCommands (zonder GUILD_ID)
        // Dit zorgt ervoor dat de bot de "Supports Commands" badge krijgt.
        await rest.put(
            Routes.applicationCommands(process.env.CLIENT_ID), 
            { body: commands }
        );

        console.log('Succes! De globale commando\'s zijn geregistreerd.');
        console.log('Let op: Het kan 24 tot 48 uur duren voordat Discord de badge op je bot-profiel plaatst.');
    } catch (error) {
        console.log(`Er is een fout opgetreden: ${error}`);
    }
})();