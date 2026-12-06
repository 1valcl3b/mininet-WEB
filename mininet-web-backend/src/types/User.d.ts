/** Usuário como a API devolve: nunca com o hash da senha. */
export interface User {
  id: string;
  username: string;
  createdAt: Date;
}

export interface UserInput {
  username: string;
  passwordHash: string;
}
