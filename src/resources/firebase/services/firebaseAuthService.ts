import { firebaseAuth } from "../config/firebase_config";

export const createUser = async (email: string, password: string) => {
    try {
        const userRecord = await firebaseAuth.createUser({ email, password });
        return userRecord;
    } catch (err) {
        throw err;
    }
};

export const getUserByUid = async (uid: string) => {
    try {
        return await firebaseAuth.getUser(uid);
    } catch (err) {
        throw err;
    }
};

export const getUserByEmail = async (email: string) => {
    try {
        return await firebaseAuth.getUserByEmail(email);
    }
    catch (err) {
        throw err;
    }
}

export const updateUser = async (uid: string, email?: string, password?: string) => {
    try {
        return await firebaseAuth.updateUser(uid, { email, password });
    } catch (err) {
        throw err;
    }
};

export const deleteUser = async (uid: string) => {
    try {
        await firebaseAuth.deleteUser(uid);
        console.log("Usuário deletado com sucesso do Firebase");
    } catch (err) {
        throw err;
    }
};