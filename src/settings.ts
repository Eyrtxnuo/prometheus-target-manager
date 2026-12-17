import process from 'node:process';
// "singleton" che legge le variabili d'ambiente.
class Settings {  
    public readonly PORT= Number(process.env.PORT) || 9089;
    public readonly TARGETS_DIR = process.env.TARGETS_PATH || '/etc/prometheus/targets';
    public readonly API_KEY = process.env.API_KEY || null;
}
export default new Settings();