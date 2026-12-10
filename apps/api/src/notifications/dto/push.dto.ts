import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class PushSubscriptionKeysDto {
  @ApiProperty({ description: 'Clave pública P-256 Diffie-Hellman del navegador (Base64URL)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(20)
  @MaxLength(255)
  p256dh!: string;

  @ApiProperty({ description: 'Secreto de autenticación del navegador (Base64URL)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10)
  @MaxLength(255)
  auth!: string;
}

export class RegisterPushSubscriptionDto {
  @ApiProperty({
    example: 'https://fcm.googleapis.com/fcm/send/example',
    description: 'Endpoint HTTPS único asignado por el servicio Push del navegador',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsUrl(
    { protocols: ['https'], require_protocol: true, require_tld: false },
    { message: 'El endpoint de suscripción Push debe ser una URL HTTPS válida' },
  )
  @MaxLength(1024)
  endpoint!: string;

  @ApiProperty({ type: PushSubscriptionKeysDto })
  @ValidateNested()
  @Type(() => PushSubscriptionKeysDto)
  keys!: PushSubscriptionKeysDto;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(255)
  userAgent?: string;
}

export class RevokePushEndpointDto {
  @ApiProperty({ description: 'Endpoint HTTPS de la suscripción a revocar en este dispositivo' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10)
  @MaxLength(1024)
  endpoint!: string;
}
