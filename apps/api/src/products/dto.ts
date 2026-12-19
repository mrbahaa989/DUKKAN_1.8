import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
export class CreateProductDto {
  @IsString() @Length(1, 80) sku!: string;
  @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsString() @Length(1, 120) barcode?: string;
  @IsOptional() @IsString() @Length(1, 40) unit?: string;
  @IsNumber() @Min(0) @Max(999999999999.99) price!: number;
  @IsNumber() @Min(0) @Max(9999999999.99) cost!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(9999999999.99) minStock?: number;
  @IsOptional() @IsString() @Length(1, 100) etaItemCode?: string;
  @IsOptional() @IsIn(['GS1','EGS']) etaItemCodeType?: 'GS1' | 'EGS';
  @IsOptional() @IsString() @Length(1, 40) taxCategoryCode?: string;
}
export class UpdateProductDto {
  @IsOptional() @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsString() @Length(1, 120) barcode?: string;
  @IsOptional() @IsString() @Length(1, 40) unit?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(999999999999.99) price?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(9999999999.99) minStock?: number;
  @IsOptional() @IsString() @Length(1, 100) etaItemCode?: string;
  @IsOptional() @IsIn(['GS1','EGS']) etaItemCodeType?: 'GS1' | 'EGS';
  @IsOptional() @IsString() @Length(1, 40) taxCategoryCode?: string;
}
