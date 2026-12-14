import { handleRequest } from '../server/app.mjs';

export const config = { api: { bodyParser: false } };
export default handleRequest;
