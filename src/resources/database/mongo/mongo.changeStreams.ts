import { startChatMessageWatcher, startUserWatcher } from "./changeStreams/watchers";


/**
 * Inicia todos os watchers de change streams do MongoDB.
 * Eles escutam alterações nos documentos em tempo real (insert, update, delete).
 */
export const initializeMongoChangeStreams = () => {
  console.log("🔄 (changeStreams) Inicializando Change Streams do MongoDB...");

  startUserWatcher();           // Watcher de usuário
  startChatMessageWatcher();    // Watcher de mensagens de chat
  // Watcher de eventos
  // Watcher de cursor de equipe
  // Watcher de form-builder
  // Watcher de formulários

  console.log("✅ (changeStreams) Change Streams ativados com sucesso.");
};