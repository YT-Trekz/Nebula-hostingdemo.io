const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { AttachmentBuilder } = require('discord.js');

async function createMerchantCard() {
  const response = await fetch("https://api.weirdgloop.org/runescape/merchant");
  const data = await response.json();

  try {
  } catch (err) {
    console.error("Merchant API error:", err);
    data = [];
  }

  const canvas = createCanvas(1000, 550);
  const ctx = canvas.getContext('2d');

  // Background (RS dark theme)
  const gradient = ctx.createLinearGradient(0, 0, 0, 550);
  gradient.addColorStop(0, "#0f172a");
  gradient.addColorStop(1, "#020617");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Main panel
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(60, 60, 880, 430);

  // GOLD GLOW BORDER
  ctx.save();
  ctx.strokeStyle = "#facc15";
  ctx.shadowColor = "#facc15";
  ctx.shadowBlur = 25;
  ctx.lineWidth = 4;
  ctx.strokeRect(60, 60, 880, 430);
  ctx.restore();

  // Title
  ctx.fillStyle = "#facc15";
  ctx.font = "bold 48px Sans";
  ctx.fillText("Travelling Merchant", 100, 140);

  // Date
  const today = new Date().toLocaleDateString();
  ctx.font = "22px Sans";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(`Stock for ${today}`, 100, 180);

  // Items
  ctx.font = "28px Sans";
  ctx.fillStyle = "#ffffff";

  let y = 240;

  for (const item of data) {
    ctx.fillText(`• ${item.name}`, 120, y);

    // Price right aligned
    const priceText = `${item.price.toLocaleString()} GP`;
    const priceWidth = ctx.measureText(priceText).width;
    ctx.fillStyle = "#22c55e";
    ctx.fillText(priceText, 900 - priceWidth, y);

    ctx.fillStyle = "#ffffff";
    y += 60;
  }

  ctx.font = "18px Sans";
  ctx.fillStyle = "#64748b";
  ctx.fillText("Auto-updated daily • RuneScape Travelling Merchant", 100, 520);

  return new AttachmentBuilder(canvas.toBuffer("image/png"), {
    name: "merchant.png"
  });
}

module.exports = createMerchantCard;