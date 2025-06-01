import { connectDatabase } from "./database/connection";
import { initializeFirebase } from "./firebase/config/firebase_config";


export const initializeServerServices = async () => {
    await connectDatabase();    // Conecta ao banco de dados Santa Avalia (MongoDB)
    initializeFirebase();       // Inicializa o serviço Firebase da aplicação
};