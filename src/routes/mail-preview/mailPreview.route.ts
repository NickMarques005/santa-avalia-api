import { mailTemplates } from '@resources/mail/mailTemplates/mailTemplates';
import express from 'express';

const mailPreviewRouter = express.Router();

mailPreviewRouter.get('/welcome', (req, res) => {
    const html = mailTemplates.welcomeUser({ name: 'Nicolas Marques' }).html;
    res.send(html);
});

mailPreviewRouter.get('/verify', (req, res) => {
    const html = mailTemplates.verifyAccount({ name: 'Nicolas Marques', role: "avaliador", verifyLink: 'https://santa-avalia.com/verificar' }).html;
    res.send(html);
});


export default mailPreviewRouter;
