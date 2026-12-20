import { IsString, Matches } from 'class-validator';

import { GROUP_REQUEST_LINK_CONFIG } from '../group-request-link.constants.js';

const tokenLength = Math.ceil((GROUP_REQUEST_LINK_CONFIG.TOKEN_BYTES * 8) / 6);

const tokenPattern = new RegExp(`^[A-Za-z0-9_-]{${tokenLength}}$`, 'u');

export class AccessGroupRequestDto {
  @IsString()
  @Matches(tokenPattern, { message: 'Invalid link token format' })
  token!: string;
}
