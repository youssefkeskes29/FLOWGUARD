// Tiny MQTT broker for development when Mosquitto is not installed (uses aedes, a devDependency).
// Usage: node tools/dev-broker.js [port=1883]
// On the real gateway use Mosquitto (port 1883, WebSocket 9001) instead.
import net from 'node:net';
import createAedes from 'aedes';

const port = Number(process.argv[2] || process.env.MQTT_PORT || 1883);
const broker = createAedes();
const server = net.createServer(broker.handle);
server.listen(port, () => console.log(`dev MQTT broker on mqtt://localhost:${port}`));
broker.on('client', (c) => console.log('client connected', c.id));
broker.on('clientDisconnect', (c) => console.log('client disconnected', c.id));
process.on('SIGINT', () => {
  server.close();
  broker.close(() => process.exit(0));
});
