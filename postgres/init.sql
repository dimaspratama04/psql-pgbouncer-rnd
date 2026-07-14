CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    price DECIMAL(10, 2) NOT NULL,
    stock INT NOT NULL,
    category VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO products (name, price, stock, category) VALUES 
('Laptop Pro 15', 1500.00, 50, 'Electronics'),
('Wireless Mouse', 25.50, 200, 'Electronics'),
('Mechanical Keyboard', 85.00, 100, 'Electronics'),
('Smartphone X', 999.00, 75, 'Electronics'),
('Noise Cancelling Headphones', 199.99, 120, 'Electronics'),
('Coffee Mug', 12.00, 300, 'Accessories'),
('Desk Lamp', 35.00, 80, 'Furniture'),
('Office Chair', 150.00, 40, 'Furniture'),
('Standing Desk', 350.00, 15, 'Furniture'),
('Notebook', 5.00, 500, 'Stationery'),
('Gel Pens (Pack of 10)', 8.50, 250, 'Stationery'),
('Backpack', 45.00, 90, 'Accessories'),
('Water Bottle', 18.00, 150, 'Accessories'),
('Bluetooth Speaker', 40.00, 110, 'Electronics'),
('USB-C Hub', 30.00, 180, 'Electronics'),
('Monitor 27"', 250.00, 60, 'Electronics'),
('Webcam 1080p', 50.00, 100, 'Electronics'),
('Ergonomic Mousepad', 15.00, 200, 'Accessories'),
('External SSD 1TB', 120.00, 85, 'Electronics'),
('Tablet Pro', 600.00, 45, 'Electronics');
