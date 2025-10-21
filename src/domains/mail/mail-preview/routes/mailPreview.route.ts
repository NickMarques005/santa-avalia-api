import { mailTemplates } from '@resources/mail/mailTemplates/mailTemplates';
import express from 'express';

const mailPreviewRouter = express.Router();

mailPreviewRouter.get('/welcome', (req, res) => {
    const html = mailTemplates.welcomeUser({ name: 'Usuário' }).html;
    res.send(html);
});

mailPreviewRouter.get('/verify', (req, res) => {
    const html = mailTemplates.verifyAccount({ name: 'Usuário', role: "avaliador", verifyLink: 'https://santa-avalia.com/verificar' }).html;
    res.send(html);
});


export default mailPreviewRouter;
