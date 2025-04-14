import { body } from "express-validator";
import { createValidator } from "../utils/validators/createValidator";

export const validateCreateUser = createValidator([
    body('credentials.name', "O nome precisa ter entre 3 à 25 caracteres!").isLength({ min: 3, max: 25 }),
    body('credentials.email', 'Email inválido').isEmail(),
    body('credentials.password', "A senha precisa de no mínimo 8 caracteres!").isLength({ min: 8 }),
    body('credentials.role', "O tipo de usuário é obrigatório").notEmpty(),
]);

export const validateLoginUser = createValidator([
    body('credentials.email', 'Email inválido').isEmail(),
    body('credentials.password', 'Senha inválida: mínimo de 8 caracteres.').isLength({ min: 8 }),
]);