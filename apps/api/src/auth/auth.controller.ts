import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import {
  AllowTenantSwitchBody,
  CurrentUser,
  Public,
  SkipCsrf,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { AuthService, SessionTokens } from './auth.service';
import { PasswordService } from './password.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  SwitchResidentialDto,
  UpdateProfileDto,
} from './dto/auth.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly passwordService: PasswordService,
    private readonly configService: ConfigService,
  ) {}

  @Public()
  @Get('bootstrap-status')
  @ApiOperation({
    summary: 'Indica si la plataforma requiere inicializar el primer SUPERADMIN',
  })
  getBootstrapStatus() {
    return this.authService.getBootstrapStatus();
  }

  @Public()
  @Post('bootstrap-superadmin')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Crea el primer SUPERADMIN cuando no existe ningún usuario (protegido con advisory lock PostgreSQL contra concurrencia)',
  })
  bootstrapSuperadmin(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.bootstrapSuperadmin(dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Inicia sesión y emite cookies HttpOnly seguras + token CSRF' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.authService.login(dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setAuthCookies(res, tokens);
    return { user, csrfToken: tokens.csrfToken };
  }

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Registro controlado de usuarios (bootstrap inicial si no existen usuarios; luego deshabilitado al público)',
  })
  async register(@Body() dto: RegisterDto, @Req() req: Request & { user?: RequestUser }) {
    return this.authService.registerControlled(dto, req.user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Public()
  @SkipCsrf()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Renueva y rota los tokens de sesión usando la cookie refresh HttpOnly' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawRefreshToken = req.cookies?.sac_refresh_token as string | undefined;
    const { user, tokens } = await this.authService.refreshSession(rawRefreshToken, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setAuthCookies(res, tokens);
    return { user, csrfToken: tokens.csrfToken };
  }

  @ApiCookieAuth('sac_access_token')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cierra sesión actual, revoca el refresh token y limpia las cookies' })
  async logout(
    @CurrentUser() actor: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logout(
      actor.sessionId,
      req.cookies?.sac_refresh_token as string | undefined,
      actor.userId,
      { ipAddress: req.ip, userAgent: req.headers['user-agent'] },
    );
    this.clearAuthCookies(res);
    return { message: 'Sesión cerrada correctamente' };
  }

  @ApiCookieAuth('sac_access_token')
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoca todas las sesiones activas del usuario autenticado' })
  async logoutAll(
    @CurrentUser() actor: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logoutAllSessions(actor, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.clearAuthCookies(res);
    return { message: 'Todas las sesiones fueron cerradas', ...result };
  }

  @ApiCookieAuth('sac_access_token')
  @Get('sessions')
  @ApiOperation({ summary: 'Lista las sesiones activas del usuario autenticado (sin secretos)' })
  listSessions(@CurrentUser() actor: RequestUser) {
    return this.authService.listActiveSessions(actor);
  }

  @ApiCookieAuth('sac_access_token')
  @Get('me')
  @ApiOperation({ summary: 'Obtiene el perfil, membresías, roles y permisos del usuario autenticado' })
  async me(
    @CurrentUser() actor: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.authService.getMe(actor);
    const csrfToken = (req.cookies?.sac_csrf_token as string | undefined) ?? undefined;
    if (!csrfToken) {
      const freshCsrf = this.setFreshCsrfCookie(res);
      return { user, csrfToken: freshCsrf };
    }
    return { user, csrfToken };
  }

  @ApiCookieAuth('sac_access_token')
  @AllowTenantSwitchBody()
  @Post('switch-residential')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cambia el residencial activo de la sesión previa validación en BD' })
  async switchResidential(
    @CurrentUser() actor: RequestUser,
    @Body() dto: SwitchResidentialDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, accessToken, csrfToken } = await this.authService.switchResidential(actor, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setAccessAndCsrfCookies(res, accessToken, csrfToken);
    return { user, csrfToken };
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Solicita restablecimiento de contraseña (preparado para proveedor de correo)',
  })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    return this.authService.forgotPassword(dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Restablece la contraseña usando un token válido de un solo uso' })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    return this.authService.resetPassword(dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @ApiCookieAuth('sac_access_token')
  @Patch('profile')
  @ApiOperation({ summary: 'Actualiza los datos personales del usuario autenticado' })
  async updateProfile(
    @CurrentUser() actor: RequestUser,
    @Body() dto: UpdateProfileDto,
    @Req() req: Request,
  ) {
    const user = await this.authService.updateProfile(actor, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    return { user };
  }

  @ApiCookieAuth('sac_access_token')
  @Patch('change-password')
  @ApiOperation({ summary: 'Cambia la contraseña del usuario autenticado' })
  async changePassword(
    @CurrentUser() actor: RequestUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    return this.authService.changePassword(actor, dto, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  private getCookieOptions() {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const sameSite = this.configService.get<'lax' | 'strict' | 'none'>('COOKIE_SAME_SITE', 'lax');
    const configuredSecure = this.configService.get<boolean | undefined>('COOKIE_SECURE');
    // SameSite=None exige Secure=true para cookies cross-domain (ej. Vercel <-> Railway)
    const secure = sameSite === 'none' ? true : (configuredSecure ?? isProd);
    return { secure, sameSite };
  }

  private setAuthCookies(res: Response, tokens: SessionTokens): void {
    const { secure, sameSite } = this.getCookieOptions();
    res.cookie('sac_access_token', tokens.accessToken, {
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
      maxAge: 15 * 60 * 1000,
    });
    res.cookie('sac_refresh_token', tokens.refreshToken, {
      httpOnly: true,
      secure,
      sameSite,
      path: '/api/v1/auth',
      expires: tokens.refreshExpiresAt,
    });
    res.cookie('sac_csrf_token', tokens.csrfToken, {
      httpOnly: false,
      secure,
      sameSite,
      path: '/',
      expires: tokens.refreshExpiresAt,
    });
  }

  private setAccessAndCsrfCookies(res: Response, accessToken: string, csrfToken: string): void {
    const { secure, sameSite } = this.getCookieOptions();
    res.cookie('sac_access_token', accessToken, {
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
      maxAge: 15 * 60 * 1000,
    });
    res.cookie('sac_csrf_token', csrfToken, {
      httpOnly: false,
      secure,
      sameSite,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  private setFreshCsrfCookie(res: Response): string {
    const { secure, sameSite } = this.getCookieOptions();
    const csrfToken = this.passwordService.generateOpaqueToken(24);
    res.cookie('sac_csrf_token', csrfToken, {
      httpOnly: false,
      secure,
      sameSite,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    return csrfToken;
  }

  private clearAuthCookies(res: Response): void {
    const { secure, sameSite } = this.getCookieOptions();
    res.clearCookie('sac_access_token', { httpOnly: true, secure, sameSite, path: '/' });
    res.clearCookie('sac_refresh_token', {
      httpOnly: true,
      secure,
      sameSite,
      path: '/api/v1/auth',
    });
    res.clearCookie('sac_csrf_token', { httpOnly: false, secure, sameSite, path: '/' });
  }
}
