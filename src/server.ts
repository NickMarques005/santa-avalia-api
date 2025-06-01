import { ENV } from './config/environment';
import app from './app';
import { initializeServerServices } from './resources';

const PORT = ENV.PORT || 5000;

const startServer = async () => {
    try {
        await initializeServerServices();       // Inicialização dos serviços do servidor (banco de dados, firebase, socket,...)

        app.listen(PORT, () => {
            console.log(`🚀 Servidor rodando na porta ${PORT}`);
        });
    } catch (error) {
        console.error('❌ Falha ao iniciar o servidor:', error);
        process.exit(1);
    }
};

startServer();      // Inicialização do servidor
