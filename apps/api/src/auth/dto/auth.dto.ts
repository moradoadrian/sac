import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin@residencial.com' })
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'SacSecure#2026' })
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ description: 'Residencial preferido si el usuario tiene varias membresías' })
  @IsOptional()
  @IsUUID('4')
  residentialId?: string;
}

export class RegisterDto {
  @ApiProperty({ example: 'nuevo@residencial.com' })
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'SacSecure#2026' })
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'La contraseña debe incluir mayúsculas, minúsculas y al menos un número',
  })
  password: string;

  @ApiProperty({ example: 'Ana' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  firstName: string;

  @ApiProperty({ example: 'López' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  lastName: string;

  @ApiPropertyOptional({ example: '+52 55 1234 5678' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}

export class SwitchResidentialDto {
  @ApiProperty({ description: 'UUID del residencial al que desea cambiar el contexto activo' })
  @IsUUID('4', { message: 'residentialId debe ser un UUID válido' })
  residentialId: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'usuario@residencial.com' })
  @IsEmail({}, { message: 'Correo electrónico inválido' })
  @MaxLength(255)
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(20)
  @MaxLength(256)
  token: string;

  @ApiProperty({ example: 'NuevaClave#2026' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'La contraseña debe incluir mayúsculas, minúsculas y al menos un número',
  })
  newPassword: string;
}

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Carlos' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Mendoza' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({ example: '+52 477 123 4567' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  currentPassword: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'La nueva contraseña debe incluir mayúsculas, minúsculas y al menos un número',
  })
  newPassword: string;
}
