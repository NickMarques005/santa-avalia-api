/** "Sobre" do perfil (todos opcionais; string vazia = não preenchido). */
export interface ProfileAbout {
    bio: string;
    institution: string;
    position: string;
    lattesUrl: string;
    linkedinUrl: string;
    websiteUrl: string;
}

export interface EditProfileValues {
    about?: Partial<ProfileAbout>;
    name?: string;
    avatar?: string;
    avatarId?: string | null;
    isProfilePrivate?: boolean;
}