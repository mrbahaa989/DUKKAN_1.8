import { IsOptional, IsString, Length } from 'class-validator';
export class SupplierDto {
  @IsString() @Length(2, 200) name!: string;
  @IsOptional() @IsString() @Length(3, 40) phone?: string;
  @IsOptional() @IsString() @Length(3, 80) taxNumber?: string;
}
export class UpdateSupplierDto {
  @IsOptional() @IsString() @Length(2, 200) name?: string;
  @IsOptional() @IsString() @Length(3, 40) phone?: string;
  @IsOptional() @IsString() @Length(3, 80) taxNumber?: string;
}
