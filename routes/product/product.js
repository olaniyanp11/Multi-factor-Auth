const express  = require('express');
const router   = express.Router();
const Product  = require('../../models/Product');
const path     = require('path');
const multer   = require('multer');
const fs       = require('fs');
const crypto   = require('crypto');
const User     = require('../../models/User');
const authenticateToken = require('../../middlewares/checkLog');
const requireRole = require("../../middlewares/checkrole");
const getUser = require('../../middlewares/getUser');

// ─── Multer Setup ─────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, 'public/images/products'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const uniqueSuffix = Date.now() + '-' + crypto.randomBytes(6).toString('hex');
    cb(null, req.user.userId + '-product-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage });

// ─── Create Product Form ──────────────────────────────────────
router.get('/create', authenticateToken, getUser, requireRole("admin"), async (req, res) => {
  if (!req.user) {
    req.flash('error', 'User not found.');
    return res.redirect('/login');
  }

  res.render('products/create', { title: 'Add Product', user: req.user });
});

// ─── Create Product ───────────────────────────────────────────
router.post('/create', authenticateToken, getUser, requireRole("admin"), upload.single('image'), async (req, res) => {
  try {
    const { title, description, price, category, quantity } = req.body;

    await Product.create({
      owner: req.user._id,
      title,
      description,
      price,
      category,
      quantity,
      image: req.file ? '/images/products/' + req.file.filename : '/images/products/default.jpg'
    });

    req.flash('success', 'Product listed!');
    res.redirect('/products/my');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to create product.');
    res.redirect('/products/create');
  }
});

// ─── List All Products ────────────────────────────────────────
router.get('/all', getUser, async (req, res) => {
  const user = req.user;
  if (!user) {
    req.flash('error', 'User not found.');
    return res.redirect('/login');
  }

  const products = await Product.find({ isDeleted: false }).populate('owner');

  res.render('products/all', {
    title: 'All Products',
    products,
    user
  });
});

// ─── List My Products ─────────────────────────────────────────
router.get('/my', authenticateToken, async (req, res) => {
  const user = await User.findById(req.user.userId);
  if (!user) {
    req.flash('error', 'User not found.');
    return res.redirect('/login');
  }
  const products = await Product.find({ owner: req.user.userId, isDeleted: false });
  res.render('products/my-product', { title: 'My Products', products, user });
});

// ─── Show Single Product ─────────────────────────────────────
router.get('/:id', authenticateToken, async (req, res) => {
  const user = await User.findById(req.user.userId);
  if (!user) {
    req.flash('error', 'User not found.');
    return res.redirect('/login');
  }
  const product = await Product.findById(req.params.id).populate('owner');
  if (!product || product.isDeleted) return res.status(404).render('404');
  res.render('products/show', { title: product.title, product, user });
});

// ─── Delete Product (Soft Delete) ─────────────────────────────
router.post('/:id/delete', authenticateToken, async (req, res) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, owner: req.user.userId });
    if (!product) {
      req.flash('error', 'Product not found.');
      return res.redirect('/products/my');
    }

    if (product.image && product.image !== '/images/products/default.jpg') {
      const imagePath = path.resolve('public', product.image);
      try {
        fs.unlinkSync(imagePath);
      } catch (err) {
        console.error('Error deleting image:', err.message);
      }
    }

    product.isDeleted = true;
    await product.save();

    req.flash('success', 'Product removed');
    res.redirect('/products/my');
  } catch (error) {
    console.error(error);
    req.flash('error', 'Error deleting product');
    res.redirect('/products/my');
  }
});

// ─── Edit Product Form ───────────────────────────────────────
router.get('/:id/edit', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    const product = await Product.findOne({ _id: req.params.id, owner: req.user.userId });
    if (!product || !user) {
      req.flash('error', 'Unauthorized access or product not found.');
      return res.redirect('/products/my');
    }
    res.render('products/edit', { title: 'Edit Product', product, user });
  } catch (err) {
    console.error(err);
    req.flash('error', 'Error loading product for edit.');
    res.redirect('/products/my');
  }
});

// ─── Edit Product (POST) ─────────────────────────────────────
router.post('/:id/edit', authenticateToken, upload.single('image'), async (req, res) => {
  try {
    const { title, description, price, category, quantity } = req.body;
    const product = await Product.findOne({ _id: req.params.id, owner: req.user.userId });
    if (!product) {
      req.flash('error', 'Product not found or unauthorized');
      return res.redirect('/products/my');
    }

    product.title = title || product.title;
    product.description = description || product.description;
    product.price = price || product.price;
    product.category = category || product.category;
    product.quantity = quantity || product.quantity;
    if (quantity > 0) product.isSold = false;

    if (req.file) {
      if (product.image && product.image !== '/images/products/default.jpg') {
        const oldImagePath = path.resolve('public', product.image);
        try {
          fs.unlinkSync(oldImagePath);
        } catch (e) {
          console.warn('Could not delete old image:', e.message);
        }
      }
      product.image = '/images/products/' + req.file.filename;
    }

    await product.save();
    req.flash('success', 'Product updated successfully');
    res.redirect('/products/my');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Error updating product');
    res.redirect('/products/my');
  }
});

module.exports = router;
