const express = require('express');
const router = express.Router();
const Order = require('../../models/Order');
const Product = require('../../models/Product');
const User = require('../../models/User');
const authenticateToken = require('../../middlewares/checkLog');
const Transaction = require('../../models/Transaction');

// 📥 GET all orders for logged-in buyer
router.get('/', authenticateToken, async (req, res) => {
  try {
    const currentUser = await User.findById(req.user.userId);
    if (!currentUser) {
      req.flash('error', 'User not found.');
      return res.redirect('/login');
    }

    const transactions = await Order.find({ buyer: currentUser._id })
      .populate('product')
      .populate('seller');

    res.render('orders/index', { title: 'My Orders', transactions, user: currentUser });
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to load orders');
    res.redirect('/');
  }
});

// 📤 POST create order after payment success
router.post('/create', authenticateToken, async (req, res) => {
  const currentUser = await User.findById(req.user.userId);
  if (!currentUser) {
    req.flash('error', 'User not found.');
    return res.redirect('/login');
  }

  const { productId, address, contact, amount, reference, quantity } = req.body;

  try {
    const product = await Product.findById(productId);
    if (!product || product.isSold) {
      req.flash('error', 'Product unavailable');
      return res.redirect('/products');
    }

    const order = new Order({
      buyer: currentUser._id,
      seller: product.seller, // ✅ using 'seller' instead of 'owner'
      product: product._id,
      amount,
      quantity,
      address,
      contact,
      reference,
      status: 'pending'
    });

    await order.save();

    req.flash('success_msg', 'Order placed successfully');
    res.redirect('/orders');
  } catch (error) {
    console.error(error);
    req.flash('error', 'Error placing order');
    res.redirect('/products');
  }
});

// ✅ Buyer confirms delivery
router.post('/confirm-delivery/:orderId', authenticateToken, async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);

    if (!order || String(order.buyer) !== req.user.userId) {
      req.flash('error', 'Unauthorized or invalid order');
      return res.redirect('/orders');
    }

    if (order.status !== 'shipped') {
      req.flash('error', 'Order not yet shipped');
      return res.redirect('/orders');
    }

    order.status = 'delivered';
    order.buyerConfirmed = true;
    order.sellerPaid = true;
    await order.save();

    req.flash('success_msg', 'Delivery confirmed. Seller will be paid.');
    res.redirect('/orders');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Error confirming delivery');
    res.redirect('/orders');
  }
});

// ❌ Soft-delete a product (only if it's your product and not sold)
router.post('/delete-product/:productId', authenticateToken, async (req, res) => {
  try {
    const product = await Product.findById(req.params.productId);
    if (!product || String(product.seller) !== req.user.userId) {
      req.flash('error', 'Unauthorized or product not found');
      return res.redirect('/dashboard');
    }

    if (product.isSold) {
      req.flash('error', 'Cannot delete a sold product');
      return res.redirect('/dashboard');
    }

    product.isDeleted = true;
    await product.save();

    req.flash('success_msg', 'Product deleted successfully');
    res.redirect('/dashboard');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to delete product');
    res.redirect('/dashboard');
  }
});
router.post('/delete-order/:orderId', authenticateToken, async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId).populate('product');

    if (!order) {
      req.flash('error', 'Order not found.');
      return res.redirect('/orders');
    }

    if (String(order.buyer) !== req.user.userId) {
      req.flash('error', 'Unauthorized to delete this order.');
      return res.redirect('/orders');
    }

    // ❗ Check if order has been paid for
    const existingTransaction = await Transaction.findOne({
      relatedOrder: order._id,
      status: 'success',
    });

    if (existingTransaction) {
      req.flash('error', 'Cannot delete an order that has been paid for.');
      return res.redirect('/orders');
    }

    if (order.status !== 'pending' && order.status !== 'cancelled') {
      req.flash('error', `Order cannot be deleted. Current status is '${order.status}'.`);
      return res.redirect('/orders');
    }

    // Reset isSold flag if needed
    if (order.product && order.product.isSold) {
      order.product.isSold = false;
      await order.product.save();
    }

    await Order.findByIdAndDelete(req.params.orderId);

    req.flash('success_msg', 'Order deleted successfully.');
    res.redirect('/orders');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to delete order.');
    res.redirect('/orders');
  }
});
// 🧾 GET seller's sold products (transactions)
router.get('/transactions', authenticateToken, async (req, res) => {
  try {
    const currentUser = await User.findById(req.user.userId);
    if (!currentUser) {
      req.flash('error', 'User not found');
      return res.redirect('/login');
    }
const soldProductsOrders = await Order.find({ seller: currentUser._id })
  .populate('product')
  .populate('buyer')
  .sort({ createdAt: -1 })
  .lean(); // makes objects easier to work with

// Fetch related transactions in batch
const orderIds = soldProductsOrders.map(o => o._id);
const transactions = await Transaction.find({ relatedOrder: { $in: orderIds } }).lean();

const transactionMap = {};
transactions.forEach(tx => {
  transactionMap[tx.relatedOrder.toString()] = tx;
});

// Attach transaction status to each order
soldProductsOrders.forEach(order => {
  order.paymentStatus = transactionMap[order._id.toString()]?.status || 'pending';
});


    res.render('transactions/index', {
      title: 'My Sold Products',
      transactions: soldProductsOrders,
      user: currentUser
    });
  } catch (err) {
    console.error(err);
    req.flash('error', 'Failed to load sold products');
    res.redirect('/');
  }
});

// 📦 Seller marks an order as shipped
router.post('/mark-shipped/:id', authenticateToken, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      req.flash('error', 'Order not found');
      return res.redirect('/orders/transactions');
    }

    if (String(order.seller) !== req.user.userId) {
      req.flash('error', 'You are not authorized to mark this order as shipped.');
      return res.redirect('/orders/transactions');
    }

    if (order.status !== 'pending') {
      req.flash('error', 'Only pending orders can be marked as shipped');
      return res.redirect('/orders/transactions');
    }

    order.status = 'shipped';
    await order.save();

    req.flash('success_msg', 'Order marked as shipped.');
    res.redirect('/orders/transactions');
  } catch (err) {
    console.error(err);
    req.flash('error', 'Something went wrong');
    res.redirect('/orders/transactions');
  }
});

module.exports = router;
