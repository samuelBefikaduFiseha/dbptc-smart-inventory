import { ReferencePage } from './reference-page';
import { categoriesConfig, departmentsConfig, locationsConfig, staffConfig, suppliersConfig } from './resources';

export const DepartmentsPage = () => <ReferencePage config={departmentsConfig} />;
export const CategoriesPage = () => <ReferencePage config={categoriesConfig} />;
export const LocationsPage = () => <ReferencePage config={locationsConfig} />;
export const SuppliersPage = () => <ReferencePage config={suppliersConfig} />;
export const StaffPage = () => <ReferencePage config={staffConfig} />;
